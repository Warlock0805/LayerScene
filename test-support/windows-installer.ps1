param([Parameter(Mandatory=$true)][string]$Exe,[Parameter(Mandatory=$true)][string]$Root,[switch]$Denied)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
# 仅在新建目录调用插件管理命令，不启动桌面会话或 Windows 沙箱。
$env:CODEX_HOME=Join-Path $Root '插件 空间'
$local=Join-Path $Root '用户 空间'
$env:TEMP=Join-Path $Root 'tmp'
$env:TMP=$env:TEMP
New-Item -ItemType Directory -Path $env:CODEX_HOME,$local,$env:TEMP | Out-Null
Set-Location -LiteralPath $Root
[void][Reflection.Assembly]::LoadFrom($Exe)
$cli=[Installer]::FindCodex()
$progress=[Action[string]]{param($message) Write-Host $message}
$setup=[Installer]::new($local,$progress)
$setup.ConfirmDownload=[Func[bool]]{throw '本机命令可用时不应请求下载'}
if($Denied){
    # Windows 对目录执行返回 ERROR_ACCESS_DENIED。保留真实管理命令供独立复查。
    $setup.GetType().GetField('cli','Instance,NonPublic').SetValue($setup,[string]$Root)
    $originalPath=$env:PATH
    $env:PATH="$env:SystemRoot\System32"
    $principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    Write-Host ('Administrator='+$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))
    $answers=[Collections.Generic.List[bool]]::new()
    $setup.ConfirmDownload=[Func[bool]]{ $answers.Add($false); return $false }
    try { [void]$setup.Install(); throw '取消后仍继续' }
    catch { if($_.Exception.GetBaseException() -isnot [OperationCanceledException]){throw} }
    $cancelled=[IO.File]::ReadAllText($setup.LogPath)
    if($answers.Count -ne 1 -or $cancelled -notmatch 'Win32=5\b' -or
        $cancelled -notmatch '已取消下载' -or $cancelled -match 'registry.npmjs.org' -or
        (Get-ChildItem -Force -LiteralPath $local,$env:CODEX_HOME)){throw '取消下载未生效'}
    $copy=$setup.GetType().GetMethod('CopyArchive',[Reflection.BindingFlags]'Instance,NonPublic')
    try { $copy.Invoke($setup,@([IO.MemoryStream]::new([byte[]](1,2,3)),[IO.Stream]::Null)); throw '接受了不完整的下载包' }
    catch { if($_.Exception.GetBaseException() -isnot [IO.InvalidDataException]){throw} }
    if($env:LAYERSCENE_TEST_CLI_DOWNLOAD -ne '1'){Write-Host 'PASS cancel';return}
    $setup.ConfirmDownload=[Func[bool]]{ $answers.Add($true); return $true }
    if($setup.Detect() -or $answers.Count -ne 2){throw '备用命令探测结果不符'}
    $detectedLog=$setup.LogPath
}
if(!$setup.Install()){throw '首次安装未完成'}
if($Denied){
    $env:PATH=$originalPath
    if($setup.LogPath -ne $detectedLog){throw '缺少完整的检查与安装日志'}
    $log=[IO.File]::ReadAllText($setup.LogPath)
    if($answers.Count -ne 2 -or $log -notmatch 'Win32=5\b' -or $log -notmatch '备用命令 SHA-256 核对通过' -or $log -notmatch '核对完成'){throw '缺少确认、切换或验收日志'}
    if($log.Contains($Root) -or $log.Contains($env:USERPROFILE)){throw '诊断中包含个人路径'}
    $remaining=@(Get-ChildItem -LiteralPath (Join-Path $local 'LayerScene\installer') -Force)
    if($remaining.Count -ne 1 -or $remaining[0].Name -notlike 'Codex-*-NOTICE.txt'){throw '临时管理工具未回收'}
}
function Read-SetupState {
    $reply=& $cli plugin list --marketplace layerscene-local --json
    if($LASTEXITCODE){throw 'Codex 查询失败'}
    $state=($reply | ConvertFrom-Json).installed
    if($state.Count -ne 1 -or !$state[0].installed -or !$state[0].enabled -or
       $state[0].pluginId -ne 'layerscene@layerscene-local'){throw '插件状态异常'}
    return $state[0]
}
$initial=Read-SetupState
$version=([Diagnostics.FileVersionInfo]::GetVersionInfo($Exe)).FileVersion -replace '\.0$',''
if($initial.version -ne $version){throw '安装版本不匹配'}
node "$PSScriptRoot\windows-mcp-registration.mjs" $cli $version
if($LASTEXITCODE){throw 'MCP registration failed after installation'}
if($Denied){Write-Host "PASS $version";return}
$config=Join-Path $env:CODEX_HOME 'config.toml'
$before=[Convert]::ToBase64String([IO.File]::ReadAllBytes($config))
if($setup.Install()){throw '重复安装未跳过'}
$cacheFile=Join-Path $env:CODEX_HOME "plugins\cache\layerscene-local\layerscene\$version\canvas.json"
$hash=[Convert]::ToBase64String([IO.File]::ReadAllBytes($cacheFile))
[IO.File]::WriteAllText($cacheFile,'{}')
if($setup.Install() -or [Convert]::ToBase64String([IO.File]::ReadAllBytes($cacheFile)) -ne $hash){throw '插件缓存修复失败'}

function Assert-SetupBlocked($instance,$reason) {
    try { [void]$instance.Install() }
    catch {
        if($_.Exception.GetBaseException().Message.Contains($reason)){return}
        throw
    }
    throw '未拦截冲突'
}
$other=Join-Path $Root '其他目录'
$conflict=[Installer]::new($other,$progress)
$conflict.GetType().GetField('cli','Instance,NonPublic').SetValue($conflict,[string]$Root)
$oldPath=$env:PATH
try {
    $env:PATH=Split-Path -LiteralPath $cli
    Assert-SetupBlocked $conflict '已有其他来源'
    $log=[IO.File]::ReadAllText($conflict.LogPath)
    if($log -notmatch '探测本机命令 2' -or $log -match '等待确认下载'){throw '未正确切换至可用本机入口'}
} finally { $env:PATH=$oldPath }
if(Test-Path -LiteralPath $other){throw '冲突时仍写入目标目录'}

# 当前测试账号已经登记隔离目录，窗口使用默认安装位置时必须停在来源冲突。
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
foreach($choice in @('取消','下载并继续')){
    $dialog=[Activator]::CreateInstance([Installer].Assembly.GetType('DownloadPrompt'),$true)
    try {
        $dialog.Opacity=0
        $dialog.Show()
        if($dialog.AcceptButton.Text -ne '取消' -or $dialog.CancelButton.Text -ne '取消' -or
            !($dialog.Controls | Where-Object Text -Like '*registry.npmjs.org*165 MiB*')){throw '下载确认提示或默认操作异常'}
        ($dialog.Controls | Where-Object Text -EQ $choice).PerformClick()
        $expected=if($choice -eq '取消'){'Cancel'}else{'OK'}
        if($dialog.DialogResult.ToString() -ne $expected){throw '下载确认按钮无效'}
    } finally { $dialog.Dispose() }
}
$form=[Activator]::CreateInstance([Installer].Assembly.GetType('Setup'),$true)
try {
    $form.Opacity=0
    $form.ShowInTaskbar=$false
    $form.Show()
    $button=$form.AcceptButton
    $limit=[DateTime]::UtcNow.AddSeconds(60)
    while(!$button.Enabled -and [DateTime]::UtcNow -lt $limit){
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 50
    }
    if($button.Text -ne '重试'){throw ('未识别来源冲突 '+$button.Text)}
    $button.PerformClick()
    $limit=[DateTime]::UtcNow.AddSeconds(90)
    while(!$button.Enabled -and [DateTime]::UtcNow -lt $limit){
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 50
    }
    $link=$form.Controls | Where-Object Text -EQ '查看安装日志'
    if(!$link.Visible -or !$link.Enabled -or $button.Text -ne '重试' -or
        !($form.Controls | Where-Object Text -Like '*已有其他来源*')){throw '来源冲突时缺少操作提示或可用日志入口'}
} finally { $form.Dispose() }
$source=Join-Path $local 'LayerScene\markets'
$market=Get-ChildItem -LiteralPath $source -Directory | Select-Object -First 1
# 单独的插件管理目录模拟登记市场后、安装插件前中断。
$originalHome=$env:CODEX_HOME
try {
    $env:CODEX_HOME=Join-Path $Root '首次登记'
    New-Item -ItemType Directory -Path $env:CODEX_HOME|Out-Null
    & $cli plugin marketplace add $market.FullName --json|Out-Null
    if($LASTEXITCODE){throw '未能准备仅登记市场的状态'}
    $resume=[Installer]::new($local,$progress)
    if($resume.Detect() -or !$resume.Install() -or (Read-SetupState).version -ne $version){throw '登记后继续安装失败'}
    Write-Host 'PASS registered market before plugin install'
} finally { $env:CODEX_HOME=$originalHome }
$sentinel=Join-Path $market.FullName 'layerscene\canvas.json'
$marker=[Guid]::NewGuid().ToString()
[IO.File]::WriteAllText($sentinel,$marker)
Assert-SetupBlocked $setup '文件校验未通过'
if([IO.File]::ReadAllText($sentinel) -ne $marker){throw '覆盖了原来源文件'}
if([Convert]::ToBase64String([IO.File]::ReadAllBytes($config)) -cne $before){throw '意外修改了插件配置'}
if((Read-SetupState).version -ne $version){throw '原安装已改变'}
Write-Host "PASS $version"
