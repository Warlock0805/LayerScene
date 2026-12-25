param([Parameter(Mandatory=$true)][string]$Exe,[Parameter(Mandatory=$true)][string]$Root)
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
if(!$setup.Install()){throw '首次安装未完成'}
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
$config=Join-Path $env:CODEX_HOME 'config.toml'
$before=[Convert]::ToBase64String([IO.File]::ReadAllBytes($config))
if($setup.Install()){throw '重复安装未跳过'}

function Assert-SetupBlocked($instance,$reason) {
    try { [void]$instance.Install() }
    catch {
        if($_.Exception.GetBaseException().Message.Contains($reason)){return}
        throw
    }
    throw '未拦截冲突'
}
$other=Join-Path $Root '其他目录'
Assert-SetupBlocked ([Installer]::new($other,$progress)) '已有其他来源'
if(Test-Path -LiteralPath $other){throw '冲突时仍写入目标目录'}
$source=Join-Path $local 'LayerScene\markets'
$market=Get-ChildItem -LiteralPath $source -Directory | Select-Object -First 1
$sentinel=Join-Path $market.FullName 'layerscene\canvas.json'
$marker=[Guid]::NewGuid().ToString()
[IO.File]::WriteAllText($sentinel,$marker)
Assert-SetupBlocked $setup '文件校验未通过'
if([IO.File]::ReadAllText($sentinel) -ne $marker){throw '覆盖了原来源文件'}
if([Convert]::ToBase64String([IO.File]::ReadAllBytes($config)) -cne $before){throw '意外修改了插件配置'}
if((Read-SetupState).version -ne $version){throw '原安装已改变'}
Write-Host "PASS $version"
