using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32;

// 仅处理启动异常的旧版和用户确认的 MCP 迁移。核对同一进程和会话，备份完成后再停止。
public sealed partial class Installer {
    public string PauseReason { get; private set; }
    public bool CanContinueAtLogin { get { return !String.IsNullOrEmpty(PauseReason); } }
    string pausedProof,loginProof;
    bool RecoverableVersion { get { return Current=="0.1.29"||Current=="0.1.31"; } }

    [DllImport("shell32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CommandLineToArgvW(string command,out int count);
    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr data);

    internal static bool SameWindowsSession(string owner,int session) {
        using(var current=WindowsIdentity.GetCurrent())
        using(var self=Process.GetCurrentProcess())return session==self.SessionId&&owner==current.User.Value;
    }
    internal static bool MatchesEditor(string command,string binary,string entry) {
        if(String.IsNullOrEmpty(command))return false;
        int count;
        IntPtr args=CommandLineToArgvW(command,out count);
        if(args==IntPtr.Zero)return false;
        try {
            if(count!=2)return false;
            string exe=Marshal.PtrToStringUni(Marshal.ReadIntPtr(args));
            string file=Marshal.PtrToStringUni(Marshal.ReadIntPtr(args,IntPtr.Size));
            return Path.IsPathRooted(exe)&&Path.IsPathRooted(file)&&Same(exe,binary)&&Same(file,entry);
        } finally { LocalFree(args); }
    }

    static int Listener() {
        var output=Run(Path.Combine(Environment.SystemDirectory,"netstat.exe"),"-ano -p TCP");
        var rows=output.Split('\n').Select(line=>line.Split((char[])null,StringSplitOptions.RemoveEmptyEntries))
            .Where(c=>c.Length==5 && c[0]=="TCP" && c[1]=="127.0.0.1:4325" && c[2]=="0.0.0.0:0").ToArray();
        int pid;
        if(rows.Length!=1||!Int32.TryParse(rows[0][4],out pid)||pid<=0)
            throw new Exception("无法确认原编辑器进程，原服务已保留。请核对端口后重试。");
        return pid;
    }
    Exception PauseUpgrade(string reason) {
        if(EnableLogin){pausedProof=ExpectedProof();PauseReason=reason;}
        return new Exception(reason);
    }
    Exception ProtectedService() {
        return RecoverableVersion?PauseUpgrade("当前用户不能安全关闭旧版编辑器。"):new Exception("请使用原登录用户关闭旧版编辑器后重试。");
    }
    void VerifyProcess(Process process) {
        if(process.HasExited||process.Id!=Listener())throw new Exception("旧编辑器已经变化，请保留现场并重新检查。");
        string plugin=Path.Combine(cache,Current);
        string binary=Path.Combine(plugin,@"runtime\node\node.exe");
        string entry=Path.Combine(plugin,@"app\src\editor\start.js");
        try {
            using(var info=new ManagementObject("Win32_Process.Handle='"+process.Id+"'")){
                info.Get();
                using(var sid=info.InvokeMethod("GetOwnerSid",null,null)){
                    if(sid==null||Convert.ToUInt32(sid["ReturnValue"])!=0)throw ProtectedService();
                    if(!SameWindowsSession((string)sid["Sid"],process.SessionId))throw ProtectedService();
                    if(!Same(process.MainModule.FileName,binary)||!Same(info["ExecutablePath"] as string,binary)||
                       !MatchesEditor(info["CommandLine"] as string,binary,entry))
                        throw new Exception("4325 端口的程序与正式安装的启动路径不符，已保留原服务。请核对启动来源。");
                }
            }
        } catch(UnauthorizedAccessException){throw ProtectedService();}
        catch(Win32Exception e){if(e.NativeErrorCode==5)throw ProtectedService();throw;}
        catch(ManagementException e){if(e.ErrorCode==ManagementStatus.AccessDenied)throw ProtectedService();throw;}
        if(process.HasExited||process.Id!=Listener())throw new Exception("旧服务在核对中发生变化，请重新检查。");
    }
    Process InspectEditor(bool migration=false) {
        if(!RecoverableVersion&&!(migration&&Current=="0.1.35"))throw new Exception("当前版本需要通过画布确认更新。");
        var process=Process.GetProcessById(Listener());
        try {
            VerifyProcess(process);
            // 保持同一进程句柄直到备份及第二轮检查结束，不能按名称或旧进程号另找实例。
            if(process.Handle==IntPtr.Zero)throw ProtectedService();
            Log("旧编辑器已核对，版本 "+Current+"，同一 Windows 用户与会话");
            return process;
        } catch(Win32Exception e) {
            process.Dispose();
            if(e.NativeErrorCode==5)throw ProtectedService();
            throw;
        } catch { process.Dispose();throw; }
    }
    void StopVerifiedEditor(Process process) {
        if(process==null)throw new Exception("请重新核对旧版编辑器。");
        VerifyProcess(process);
        try{process.Kill();}
        catch(Win32Exception e){if(e.NativeErrorCode==5)throw ProtectedService();throw;}
        if(!process.WaitForExit(10000))throw new Exception("旧版编辑器尚未退出，请稍后重试。");
        Log("已备份并停止核对过的旧版编辑器");
    }

    const string RunOnceKey=@"Software\Microsoft\Windows\CurrentVersion\RunOnce";
    const string ResumeValue="LayerSceneSetup";
    internal const string ResumeFlag="--resume-upgrade";
    string ResumeFolder { get { return Path.Combine(userDir,"installer","resume-"+Build.Commit); } }
    string ResumeFile { get { return Path.Combine(ResumeFolder,"LayerScene-Setup.exe"); } }
    string ResumeTicket(string id) { return Path.Combine(ResumeFolder,"resume-"+id+".pending"); }
    string ResumeCommand { get { return Quote(ResumeFile)+" "+ResumeFlag+" "; } }
    internal static bool ValidTicket(string id) {
        Guid value;
        return Guid.TryParseExact(id,"N",out value)&&value.ToString("N")==id;
    }

    internal static string LoginProof(string version,string directory,string profile,string origin,string digest) {
        return String.Join("\0",new[]{Build.Commit,Build.Digest,Build.Manifest,version,directory,profile,origin,digest});
    }
    static byte[] Entropy() { return Encoding.UTF8.GetBytes("LayerScene/Setup/"+Build.Digest); }
    static bool ProofMatches(string file,string value) {
        if(!File.Exists(file))return false;
        WindowsSession.Plain(file);
        using(var input=File.OpenRead(file))return ProofMatches(input,value);
    }
    static bool ProofMatches(FileStream input,string value) {
        if(input.Length==0||input.Length>65536)return false;
        try {
            var reader=new BinaryReader(input);
            var text=ProtectedData.Unprotect(reader.ReadBytes((int)input.Length),Entropy(),DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(text)==value;
        } catch(CryptographicException){return false;}
    }
    internal static void SaveProof(string file,string value) {
        if(ProofMatches(file,value))return;
        var data=ProtectedData.Protect(Encoding.UTF8.GetBytes(value),Entropy(),DataProtectionScope.CurrentUser);
        using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))output.Write(data,0,data.Length);
    }
    internal static bool ConsumeProof(string file,string value) {
        try {
            if(!File.Exists(file))return false;
            WindowsSession.Plain(file);
            // 独占校验与消费，关闭句柄之前先作废凭证。无效凭证保持原样。
            using(var input=File.Open(file,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){
                if(!ProofMatches(input,value))return false;
                input.SetLength(0);
                input.Flush(true);
            }
            try{File.Delete(file);}catch(IOException){}catch(UnauthorizedAccessException){}
            return true;
        } catch(FileNotFoundException){return false;}
        catch(IOException e){if((e.HResult&65535)==32)return false;throw;}
    }
    string ExpectedProof() {
        WindowsSession.CheckUser(userDir,home);
        if(!EnableLogin||!RecoverableVersion||market==null||Pending())
            throw new Exception("原安装已改变，请重新检查后选择升级。");
        var setup=WindowsSession.Snapshot(Assembly.GetExecutingAssembly().Location);
        var data=WindowsSession.Snapshot(Path.Combine(userDir,"data-location.json"));
        var launch=WindowsSession.Snapshot(Path.Combine(userDir,"editor-launch.json"));
        var explicitRoot=Environment.GetEnvironmentVariable("LAYERSCENE_EDITOR_ROOT");
        var origin=WindowsSession.Snapshot(Path.Combine(market,"release.json"));
        if(setup==null||origin==null)throw new Exception("无法核对原安装，请保留现场。");
        return LoginProof(Current,userDir,home,market,String.Join("\0",new[]{setup,origin,data,launch,explicitRoot}));
    }
    // 只在用户点击续办后登记一次。登录时从头核对归属、签名、工程和任务。
    internal void ScheduleUpgrade() {
        if(!CanContinueAtLogin)throw new Exception("请先核对原服务。");
        if(ResumeCommand.Length+32>260)throw new Exception("登录启动路径太长，请在下次登录后手动运行原安装器。");
        string proof=ExpectedProof();
        if(proof!=pausedProof)throw new Exception("工程目录或启动记录已变化，请重新检查后再安排续办。");
        WindowsSession.CheckDirectory(ResumeFolder);
        Directory.CreateDirectory(ResumeFolder);
        WindowsSession.Plain(ResumeFolder);
        using(var key=Registry.CurrentUser.CreateSubKey(RunOnceKey)){
            object before=key.GetValue(ResumeValue,null,RegistryValueOptions.DoNotExpandEnvironmentNames);
            string command=before as string;
            string id=Guid.NewGuid().ToString("N");
            if(before!=null){
                if(command==null||!command.StartsWith(ResumeCommand,StringComparison.Ordinal)||
                   !ValidTicket(id=command.Substring(ResumeCommand.Length))||
                   !ProofMatches(ResumeTicket(id),proof+"\0"+id))
                    throw new Exception("已有其他登录安排，请核对后再试。");
            }
            command=ResumeCommand+id;
            var source=Assembly.GetExecutingAssembly().Location;
            if(!File.Exists(ResumeFile))File.Copy(source,ResumeFile,false);
            if(WindowsSession.Snapshot(ResumeFile)!=WindowsSession.Snapshot(source))
                throw new Exception("安装器副本与原文件不一致，已保留现场。");
            SaveProof(ResumeTicket(id),proof+"\0"+id);
            if(!ProofMatches(ResumeTicket(id),proof+"\0"+id))throw new Exception("未能核对续办记录。");
            if(before==null){
                if(key.GetValue(ResumeValue)!=null)throw new Exception("登录设置已变化，请重新检查。");
                key.SetValue(ResumeValue,command,RegistryValueKind.String);
            }
            if(!Object.Equals(key.GetValue(ResumeValue),command))throw new Exception("无法登记下次登录操作，请手动运行安装器。");
        }
        Log("已按用户选择登记一次性升级");
    }
    internal bool TakeScheduledUpgrade(string id) {
        if(!ValidTicket(id)||!Same(Assembly.GetExecutingAssembly().Location,ResumeFile))return false;
        string proof=ExpectedProof();
        if(!ConsumeProof(ResumeTicket(id),proof+"\0"+id))return false;
        loginProof=proof;
        return true;
    }
    void RecheckScheduledUpgrade() {
        if(loginProof!=null&&loginProof!=ExpectedProof())
            throw new Exception("工程目录或原安装在续办前已变化，请重新检查。");
    }
}
