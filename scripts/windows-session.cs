using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Web.Script.Serialization;

// 安装器和登录启动器共用登记格式。登录入口没有安装、联网、命令转发或改权限的能力。
internal static class WindowsSession {
    const string Marker="windows-session.json", LinkName="叠境.lnk";
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false);

    static string Hash(Stream source) {
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(source)).Replace("-","").ToLowerInvariant();
    }
    static string Owner() {
        using(var account=WindowsIdentity.GetCurrent()) {
            if(account.IsSystem || account.IsAnonymous || account.IsGuest ||
               System.Text.RegularExpressions.Regex.IsMatch(account.Name,@"(^|\\)CodexSandbox(Offline|Online)$",
                   System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                throw new Exception("请从 Windows 登录桌面双击安装程序，使用原工程所属的用户。");
            using(var data=new MemoryStream(Encoding.UTF8.GetBytes(account.User.Value)))return Hash(data);
        }
    }
    internal static void Plain(string path) {
        for(string p=Path.GetFullPath(path);p!=null;p=Path.GetDirectoryName(p)){
            if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("启动文件包含重定向，请核对安装位置。");
        }
    }
    static bool Same(string a,string b) {
        return !String.IsNullOrEmpty(a)&&!String.IsNullOrEmpty(b)&&
            String.Equals(Path.GetFullPath(a),Path.GetFullPath(b),StringComparison.OrdinalIgnoreCase);
    }
    static Dictionary<string,object> Record(string root) {
        string path=Path.Combine(root,Marker);
        if(!File.Exists(path))return null;
        Plain(path);
        var data=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Utf8));
        if(!Object.Equals(data["schemaVersion"],1)||!Object.Equals(data["owner"],Owner()))
            throw new Exception("当前用户与已登记的叠境安装用户不一致，请回到原登录账号。");
        return data;
    }
    public static void CheckUser(string root,string home) {
        Owner();
        var prior=Record(root);
        if(prior!=null&&!Same(prior["home"] as string,home))throw new Exception("Codex 插件位置已改变，请使用原登录用户和原 Codex 配置。");
    }

    internal static string Snapshot(string path) {
        if(!File.Exists(path))return null;
        Plain(path);
        using(var source=File.OpenRead(path))return Hash(source);
    }
    static void Publish(string path,string temporary,string original) {
        if(Snapshot(path)!=original)throw new Exception("叠境启动设置在核对后已改变，请检查后重试。");
        if(original==null)File.Move(temporary,path);
        else File.Replace(temporary,path,null);
    }
    // 用 Windows Shell Unicode 接口读取目标和参数，不启动现有快捷方式。
    [ComImport,Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink {}
    [ComImport,Guid("000214F9-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW {
        void GetPath([Out,MarshalAs(UnmanagedType.LPWStr)]StringBuilder text,int size,IntPtr data,uint flags);
        void GetIDList(out IntPtr value);
        void SetIDList(IntPtr value);
        void GetDescription([Out,MarshalAs(UnmanagedType.LPWStr)]StringBuilder text,int size);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)]string value);
        void GetWorkingDirectory([Out,MarshalAs(UnmanagedType.LPWStr)]StringBuilder text,int size);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)]string value);
        void GetArguments([Out,MarshalAs(UnmanagedType.LPWStr)]StringBuilder text,int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)]string value);
        void GetHotkey(out short value);
        void SetHotkey(short value);
        void GetShowCmd(out int value);
        void SetShowCmd(int value);
        void GetIconLocation([Out,MarshalAs(UnmanagedType.LPWStr)]StringBuilder text,int size,out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)]string path,int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)]string path,uint reserved);
        void Resolve(IntPtr window,uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)]string path);
    }
    static string LinkTarget(string file,bool manual) {
        var link=(IShellLinkW)new ShellLink();
        try{
            ((IPersistFile)link).Load(file,0);
            var path=new StringBuilder(32768);
            var args=new StringBuilder(32768);
            link.GetPath(path,path.Capacity,IntPtr.Zero,0);
            link.GetArguments(args,args.Capacity);
            if(args.ToString()!=(manual?"--manual":""))throw new Exception("同名快捷方式使用了自定义参数，已保留，请先核对。");
            return path.ToString();
        }finally{Marshal.FinalReleaseComObject(link);}
    }
    static void WriteLink(string file,string entry,bool manual) {
        var link=(IShellLinkW)new ShellLink();
        try{
            link.SetPath(entry);
            if(manual)link.SetArguments("--manual");
            link.SetWorkingDirectory(Path.GetDirectoryName(entry));
            link.SetDescription("叠境本机编辑器，仅当前 Windows 用户");
            ((IPersistFile)link).Save(file,true);
        }finally{Marshal.FinalReleaseComObject(link);}
    }
    internal static void CheckDirectory(string folder) {
        if(String.IsNullOrEmpty(folder)||!Path.IsPathRooted(folder))throw new Exception("无法定位当前用户的启动目录。");
        for(string path=folder;path!=null;path=Path.GetDirectoryName(path)){
            try{
                if((File.GetAttributes(path)&FileAttributes.Directory)==0)throw new Exception("启动目录被文件占用，已保留原件。");
            }catch(DirectoryNotFoundException){continue;}
            catch(FileNotFoundException){continue;}
            Plain(path);
            return;
        }
        throw new Exception("无法访问当前用户的启动目录。");
    }
    internal static Dictionary<string,string> PreflightAt(string root,string home,string entry,string programs,string startup,string expectedHash=null) {
        CheckDirectory(Path.GetDirectoryName(entry));
        CheckUser(root,home);
        if(Directory.Exists(entry))throw new Exception("登录启动文件位置被目录占用，请先核对。");
        if(expectedHash!=null){
            var found=Snapshot(entry);
            if(found!=null&&found!=expectedHash)throw new Exception("登录启动文件已变化，已保留原件，请核对安装。");
        }
        var prior=Record(root);
        string previous=prior==null?null:prior["entry"] as string;
        var files=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(var folder in new[]{programs,startup}) {
            CheckDirectory(folder);
            string link=Path.Combine(folder,LinkName);
            if(Directory.Exists(link))throw new Exception("启动快捷方式位置被目录占用，已保留原件，请先核对。");
            var snapshot=Snapshot(link);
            if(snapshot!=null){
                string path=LinkTarget(link,Same(folder,programs));
                if(Same(path,entry))continue;
                if(!Same(path,previous)&&!Registration.PendingLink(root,home,path,programs,startup,link,snapshot))
                    throw new Exception("开始菜单或启动目录有指向其他程序的同名快捷方式，已保留，请先核对。");
            }
            files[link]=snapshot;
        }
        return files;
    }
    // 预检只核对写入、原子替换和文件占用。原配置、菜单和启动项保留到插件及数据复验完成。
    internal sealed class Registration {
        const int Menu=0,Startup=1,MarkerSlot=2;
        public sealed class Change {
            public int Slot { get; set; }
            public string Before { get; set; }
            public string After { get; set; }
        }
        readonly string[] paths;
        readonly string journal,stamp,entry,value;
        readonly Change[] changes;
        readonly bool resumed;
        static string Digest(string encoded) {
            if(encoded==null)return null;
            using(var data=new MemoryStream(Convert.FromBase64String(encoded)))return Hash(data);
        }
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,EntryPoint="CreateFileW")]
        static extern Microsoft.Win32.SafeHandles.SafeFileHandle OpenTarget(string file,uint access,FileShare share,
            IntPtr security,FileMode mode,uint flags,IntPtr template);
        static void Probe(string path,string original,int size) {
            Plain(Path.GetDirectoryName(path));
            if(original!=null){
                // 与 ReplaceFileW 核对被替换文件时相同的读取、删除与同步权限，只打开已有文件。
                const uint readDeleteSync=0x80110000,openReparsePoint=0x00200000;
                using(var file=OpenTarget(path,readDeleteSync,FileShare.ReadWrite|FileShare.Delete,
                        IntPtr.Zero,FileMode.Open,openReparsePoint,IntPtr.Zero)){
                    if(file.IsInvalid){
                        int code=Marshal.GetLastWin32Error();
                        throw new IOException("登录启动文件被占用或没有替换权限（CreateFileW Win32="+code+"），请核对后重试。");
                    }
                }
            }
            string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp",second=temp+".check";
            try{
                using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){file.SetLength(size);file.Flush(true);}
                if(original==null)File.Move(temp,second);
                else{
                    using(File.Open(second,FileMode.CreateNew,FileAccess.Write)){}
                    File.Replace(temp,second,null);
                }
            }finally{
                if(File.Exists(temp))File.Delete(temp);
                if(File.Exists(second))File.Delete(second);
            }
        }
        static Change Prepare(int slot,string path,string expected,byte[] next) {
            string before=expected==null?null:Convert.ToBase64String(File.ReadAllBytes(path));
            if(Digest(before)!=expected)throw new Exception("启动设置已变化，请重试。");
            return new Change{Slot=slot,Before=before,After=Convert.ToBase64String(next)};
        }
        static byte[] JournalKey(string root,string home,string entry,string programs,string startup) {
            return Utf8.GetBytes(Json.Serialize(new[]{Build.Version,home,entry,programs,startup,root}));
        }
        static string UserRecord(string home,string entry) {
            return Json.Serialize(new {schemaVersion=1,owner=Owner(),home=home,entry=entry,version=Build.Version});
        }
        static Change[] ReadJournal(string file,byte[] key) {
            var data=ProtectedData.Unprotect(File.ReadAllBytes(file),key,DataProtectionScope.CurrentUser);
            return Json.Deserialize<Change[]>(Utf8.GetString(data));
        }
        // 同版重打时启动器目录随摘要改变。只接续原账号已写出的确切链接，旧记录和旧启动器均保留。
        internal static bool PendingLink(string root,string home,string entry,string programs,string startup,string link,string snapshot) {
            if(String.IsNullOrEmpty(entry)||!Path.IsPathRooted(entry))return false;
            string folder=Path.GetDirectoryName(entry);
            if(String.IsNullOrEmpty(folder)||!Same(Path.GetDirectoryName(folder),Path.Combine(root,"launcher"))||
               !Same(entry,Path.Combine(folder,"LayerScene.exe")))return false;
            var digest=Snapshot(entry);
            if(digest==null||!Same(folder,Path.Combine(root,"launcher",Build.Version+"-"+digest.Substring(0,12))))return false;
            string pending=Path.Combine(folder,"registration.pending");
            if(Snapshot(pending)==null)return false;
            var changes=ReadJournal(pending,JournalKey(root,home,entry,programs,startup));
            int slot=Same(link,Path.Combine(programs,LinkName))?Menu:Startup;
            var item=changes.SingleOrDefault(x=>x.Slot==slot);
            var marker=changes.SingleOrDefault(x=>x.Slot==MarkerSlot);
            return item!=null&&Digest(item.After)==snapshot&&marker!=null&&
                Digest(marker.Before)==Snapshot(Path.Combine(root,Marker))&&
                marker.After==Convert.ToBase64String(Utf8.GetBytes(UserRecord(home,entry)));
        }
        public Registration(string root,string home,string entry,string programs,string startup) {
            Plain(entry);
            this.entry=entry;
            paths=new[]{Path.Combine(programs,LinkName),Path.Combine(startup,LinkName),Path.Combine(root,Marker)};
            string original=Snapshot(paths[MarkerSlot]);
            var links=PreflightAt(root,home,entry,programs,startup);
            string folder=Path.GetDirectoryName(entry);
            journal=Path.Combine(folder,"registration.pending");
            var key=JournalKey(root,home,entry,programs,startup);
            var items=new List<Change>();
            stamp=Snapshot(journal);
            resumed=stamp!=null;
            if(resumed)items.AddRange(ReadJournal(journal,key));
            int previousCount=items.Count;
            for(int i=Menu;i<=Startup;i++){
                string link=paths[i];
                if(!links.ContainsKey(link))continue;
                var parent=Path.GetDirectoryName(link);
                Directory.CreateDirectory(parent);
                Plain(parent);
                if(items.Any(change=>change.Slot==i))continue;
                string draft=Path.Combine(folder,Guid.NewGuid().ToString("N")+".lnk");
                try {
                    WriteLink(draft,entry,i==Menu);
                    if(!Same(LinkTarget(draft,i==Menu),entry))throw new Exception("无法核对登录快捷方式。");
                    items.Add(Prepare(i,link,links[link],File.ReadAllBytes(draft)));
                }finally{if(File.Exists(draft))File.Delete(draft);}
            }
            value=UserRecord(home,entry);
            if(!items.Any(change=>change.Slot==MarkerSlot)&&(original==null||File.ReadAllText(paths[MarkerSlot],Utf8)!=value))
                items.Add(Prepare(MarkerSlot,paths[MarkerSlot],original,Utf8.GetBytes(value)));
            changes=items.OrderBy(item=>item.Slot).ToArray();
            foreach(var item in changes){
                string path=paths[item.Slot],found=Snapshot(path);
                if(found==Digest(item.After))continue;
                if(found!=Digest(item.Before))throw new Exception("上次核对后登录设置已变化，已保留现有文件。请先核对。");
                Probe(path,found,Convert.FromBase64String(item.After).Length);
            }
            if(previousCount==changes.Length)return;
            var bytes=ProtectedData.Protect(Utf8.GetBytes(Json.Serialize(changes)),key,DataProtectionScope.CurrentUser);
            string temporary=journal+"."+Guid.NewGuid().ToString("N");
            try{
                using(var file=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write)){file.Write(bytes,0,bytes.Length);file.Flush(true);}
                Publish(journal,temporary,stamp);
                stamp=Snapshot(journal);
            }finally{if(File.Exists(temporary))File.Delete(temporary);}
        }
        void Apply(Change item,bool undo){
            string path=paths[item.Slot];
            Plain(Path.GetDirectoryName(path));
            string expected=Digest(undo?item.After:item.Before);
            string value=undo?item.Before:item.After;
            string current=Snapshot(path);
            if(current==Digest(value))return;
            if(current!=expected)throw new Exception("登录启动设置在操作期间已变化，保留原文件和恢复记录。");
            if(value==null){File.Delete(path);return;}
            string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                byte[] bytes=Convert.FromBase64String(value);
                using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){file.Write(bytes,0,bytes.Length);file.Flush(true);}
                Publish(path,temp,expected);
            }finally{if(File.Exists(temp))File.Delete(temp);}
        }
        void Finish(){
            if(stamp==null)return;
            if(Snapshot(journal)!=stamp)throw new Exception("登录启动恢复记录已改变，请核对后再继续。");
            File.Delete(journal);
        }
        // 已复验的插件版本独立于登录设置。保留接续记录直到两个入口与用户登记全部一致。
        public void Commit(){
            try{
                foreach(var item in changes)Apply(item,false);
                if(!Same(LinkTarget(paths[Menu],true),entry)||!Same(LinkTarget(paths[Startup],false),entry)||
                   File.ReadAllText(paths[MarkerSlot],Utf8)!=value)throw new IOException("请核对登录启动设置。");
                Finish();
            }catch{
                Restore();
                throw;
            }
        }
        void Restore(){
            Exception failed=null;
            foreach(var item in changes.Reverse()){
                try{Apply(item,true);}catch(Exception e){failed=e;}
            }
            if(failed!=null)throw new Exception("启动设置不能完整恢复，原记录已保留。请核对后重新运行安装器。",failed);
        }
        // 交接已归档后，外层的 CLI 或画布复查仍可能失败。只在确认目标版本不存在时取消本轮预检。
        public void CancelIfNotInstalled(string cache){
            if(resumed)return;
            try{File.GetAttributes(Path.Combine(cache,Build.Version));}
            catch(FileNotFoundException){Finish();}
            catch(DirectoryNotFoundException){Finish();}
            catch(IOException){} // 无法确认时保留恢复记录。
            catch(UnauthorizedAccessException){}
        }
    }
    static string Quote(string item) {
        if(String.IsNullOrEmpty(item)||item.Contains("\""))throw new Exception("安装位置无效。");
        return "\""+item.TrimEnd('\\')+"\"";
    }
    // 原 0.1.35 已经登记的市场和启动中的升级使用各自的完整清单，修复安装保留已验签的原来源。
    internal const string InitialRelease="9423ab879d1c594e02196440d8e03b26ab24d6cedbb39b5c487aee68d08fdf1f";
    internal const string InitialLocationHash="9ca62e85bfab20ae74829c631ddc14223b62d02344390da0d74430ec77e9badb";
    internal const string LocationFile="app/src/editor/data-location.js";
    static readonly string[] InitialMarkets={@"markets\0.1.35-d3db3a9d",@"updates\markets\0.1.35"};
    internal static bool IsInitialMarket(string root,string market) {
        return Build.Version=="0.1.35" && InitialMarkets.Any(path=>Same(market,Path.Combine(root,path))) &&
            Snapshot(Path.Combine(market,"release.json"))==InitialRelease;
    }
    internal static string InstalledMarket(string root,string home,string current) {
        if(Build.Version=="0.1.35" &&
            Snapshot(Path.Combine(home,@"plugins\cache\layerscene-local\layerscene\0.1.35",LocationFile))==InitialLocationHash){
            foreach(var path in InitialMarkets){
                string previous=Path.Combine(root,path);
                if(IsInitialMarket(root,previous))return previous;
            }
        }
        return current;
    }
    static string launchStage="核对登录用户";
    static int Launch() {
        string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LayerScene");
        Owner();
        Dictionary<string,object> record;
        try{record=Record(root);}catch{record=null;}
        string entry=System.Reflection.Assembly.GetExecutingAssembly().Location;
        if(record!=null&&(!Same(record["entry"] as string,entry)||!Object.Equals(record["version"],Build.Version)))
            throw new Exception("当前入口与登记版本不符，请在安装器中修复。");
        // 归属冲突时忽略未核实记录中的目录，仅允许当前登录用户的已验签插件提供离线反馈。
        string home=record==null?Environment.GetEnvironmentVariable("CODEX_HOME"):(string)record["home"];
        if(String.IsNullOrEmpty(home))home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
        if(!Path.IsPathRooted(home)||home.StartsWith(@"\\")||Path.GetPathRoot(home)==home)throw new Exception("请核对 Codex 的本机安装目录。");
        launchStage="校验本机启动文件";
        string market=Path.Combine(root,"markets",Build.Version+"-"+Build.Commit);
        for(int i=0;i<Build.StartupFiles.GetLength(0);i++){
            string file=Path.Combine(market,Build.StartupFiles[i,0]);
            Plain(file);
            using(var input=File.OpenRead(file))if(Hash(input)!=Build.StartupFiles[i,1])
                throw new Exception("本机启动文件校验失败，请运行安装器修复。");
        }
        launchStage="核对启动环境";
        string plugin=Path.Combine(market,"layerscene");
        string installed=InstalledMarket(root,home,market);
        string digest=Same(installed,market)?Build.ReleaseDigest:InitialRelease;
        var args=new[]{Path.Combine(plugin,@"app\src\editor\windows-session.js"),root,home,installed,Build.Version,digest,Build.Pin,record==null?"feedback":"editor"};
        var info=new ProcessStartInfo(Path.Combine(plugin,@"runtime\node\node.exe"),String.Join(" ",args.Select(Quote))) {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=plugin,RedirectStandardError=true,StandardErrorEncoding=Encoding.UTF8
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables["LOCALAPPDATA"]=Path.GetDirectoryName(root);
        using(var child=Process.Start(info)){
            var error=child.StandardError.ReadToEndAsync();
            child.WaitForExit();
            if(child.ExitCode!=0&&child.ExitCode!=2){
                var line=error.Result.Split('\n').FirstOrDefault(text=>text.StartsWith("LayerScene "));
                throw new Exception(line==null?"编辑器启动异常，请运行安装器修复。":line.Substring(11).Trim());
            }
            return child.ExitCode;
        }
    }
    [STAThread] static int Main(string[] arguments) {
        bool manual=arguments.Length==1&&arguments[0]=="--manual";
        if(arguments.Length>0&&!manual)return 1;
        bool acquired=false;
        using(var mutex=new System.Threading.Mutex(false,@"Local\LayerScene.Editor.Session")){
            try {
                try{acquired=mutex.WaitOne(12000);}catch(System.Threading.AbandonedMutexException){acquired=true;}
                if(!acquired)throw new Exception("另一个叠境入口正在启动，请稍后重试。");
                int result=Launch();
                if(manual&&result==2)System.Windows.Forms.MessageBox.Show(
                    "已打开受保护的叠境服务。请在浏览器访问 http://127.0.0.1:4325/，核对登录账号与数据位置，或点击错误提示旁的「导出反馈包」。",
                    "叠境需要核对工程目录");
                return result;
            }catch(Exception error){
                var native=error as System.ComponentModel.Win32Exception;
                string detail=error.GetType()==typeof(Exception)?error.Message:
                    "请核对登录账号、安装文件和访问权限。";
                string code=native==null?"HRESULT="+error.HResult.ToString("X8"):"Win32="+native.NativeErrorCode;
                string message=launchStage+"失败（"+code+"）。"+detail;
                if(manual)System.Windows.Forms.MessageBox.Show(message,"叠境启动需要处理");
                else{
                    try{using(var output=Console.OpenStandardError()){var bytes=Utf8.GetBytes(message);output.Write(bytes,0,bytes.Length);}}catch(IOException){}
                }
                return 1;
            }
            finally{if(acquired)mutex.ReleaseMutex();}
        }
    }
}
