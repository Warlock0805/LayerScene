@echo off
setlocal
chcp 65001 >nul
set "LAYERSCENE_LAUNCHER=%~f0"
set "LAYERSCENE_LAUNCHER_ROOT=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$text = [IO.File]::ReadAllText($env:LAYERSCENE_LAUNCHER, [Text.Encoding]::UTF8); & ([ScriptBlock]::Create($text.Substring($text.LastIndexOf('# POWERSHELL-BEGIN')))) -ProjectRoot $env:LAYERSCENE_LAUNCHER_ROOT"
set "LAUNCH_RESULT=%errorlevel%"
if not "%LAUNCH_RESULT%"=="0" pause
exit /b %LAUNCH_RESULT%

# POWERSHELL-BEGIN
param([string]$ProjectRoot)
$ErrorActionPreference = 'Stop'
$port = 4325
$address = "http://127.0.0.1:$port/"

function Get-EditorStatus {
    $listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -eq 0) { return @{ Kind = 'stopped' } }
    $owner = $listeners | Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -First 1
    try {
        $page = Invoke-WebRequest -Uri $address -UseBasicParsing -TimeoutSec 2
        if ($owner -and $page.Content -match '<title>叠境' -and $page.Content -match 'src="/app.js"' -and $page.Content -match 'name="editor-token" content="([a-f0-9]{64})"') {
            return @{ Kind = 'running'; ProcessId = [int]$owner.OwningProcess; EditorToken = $Matches[1] }
        }
    } catch { }
    return @{ Kind = 'occupied' }
}

function Open-Editor {
    Write-Host "打开叠境：$address" -ForegroundColor Green
    Start-Process $address
}

function Get-EditorNode {
    $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $node) { throw '未找到 Node.js。请先安装 Node.js 22 或更新版本，再运行此文件。' }
    $version = & $node.Source --version
    if ($version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) { throw '需要 Node.js 22 或更新版本。' }
    return $node
}

function Get-EditorLocation($status) {
    Invoke-RestMethod -Uri "${address}api/data-location" -Headers @{ 'x-layerscene-token' = $status.EditorToken } -TimeoutSec 3
}

try {
    Set-Location -LiteralPath $ProjectRoot
    $entry = Join-Path $ProjectRoot 'src\editor\start.js'
    if (-not (Test-Path -LiteralPath $entry)) { throw '未找到服务入口，请将批处理放在 LayerScene 项目根目录。' }
    $node = $null
    $restartLocation = $null
    $status = Get-EditorStatus
    if ($status.Kind -eq 'occupied') { throw "端口 $port 已被其他程序占用，或叠境暂时无法响应。请核对后再运行；不会关闭该程序或切换端口。" }
    if ($status.Kind -eq 'running') {
        Write-Host "叠境服务已在运行：$address" -ForegroundColor Cyan
        Write-Host '1. 直接打开页面'
        Write-Host '2. 关闭服务（请先在网页保存工程；进行中的请求会中断）'
        Write-Host '3. 重启服务并打开页面（请先保存工程，并等待在途请求结束）'
        Write-Host '0. 取消'
        do { $choice = Read-Host '请选择 1、2、3 或 0' } while ($choice -notin @('1','2','3','0'))
        if ($choice -eq '1') { Open-Editor; exit 0 }
        if ($choice -eq '0') { exit 0 }
        if ($choice -eq '3') {
            $node = Get-EditorNode
            try { $restartLocation = Get-EditorLocation $status }
            catch { throw '无法核对当前工程目录，请在网页设置中检查数据位置后重试。' }
            if ($restartLocation.status -ne 'ready' -or $restartLocation.source -notin @('configuration','default','environment') -or
                -not [IO.Path]::IsPathRooted([string]$restartLocation.currentDirectory) -or $restartLocation.pendingDirectory) {
                throw '当前工程目录或待切换位置需要核对，请在网页设置中处理后再重启。'
            }
        }
        $current = Get-EditorStatus
        if ($current.Kind -ne 'running' -or $current.ProcessId -ne $status.ProcessId) { throw '服务状态已经变化，请重新运行后核对。' }
        $ownerProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($status.ProcessId)"
        $absoluteEntry = [regex]::Escape($entry)
        if ($ownerProcess.Name -ne 'node.exe' -or $ownerProcess.CommandLine -notmatch "(?:^|[\s`"])(?:src[\\/]editor[\\/]start\.js|$absoluteEntry)(?:`"|\s|$)") {
            throw '无法确认该进程是叠境服务，已保留现有进程。'
        }
        Stop-Process -Id $status.ProcessId -ErrorAction Stop
        if ($choice -eq '2') {
            Write-Host '叠境服务已关闭。工程和素材文件保留。' -ForegroundColor Green
            exit 0
        }
        for ($attempt = 0; $attempt -lt 40; $attempt++) {
            $status = Get-EditorStatus
            if ($status.Kind -eq 'stopped') { break }
            Start-Sleep -Milliseconds 250
        }
        if ($status.Kind -ne 'stopped') { throw "端口 $port 尚未释放，请核对当前服务。" }
    }
    if (-not $node) { $node = Get-EditorNode }
    $env:LAYERSCENE_EDITOR_PORT = [string]$port
    if (-not $restartLocation) { $env:LAYERSCENE_EDITOR_ROOT = Join-Path $ProjectRoot '.runtime\editor-projects' }
    elseif ($restartLocation.source -eq 'environment') { $env:LAYERSCENE_EDITOR_ROOT = $restartLocation.currentDirectory }
    else { $env:LAYERSCENE_EDITOR_ROOT = $null }
    $logDirectory = Join-Path $ProjectRoot '.runtime\launcher'
    New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
    $logName = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N')
    $stdout = Join-Path $logDirectory ($logName + '.log')
    $stderr = Join-Path $logDirectory ($logName + '.error.log')
    $env:LAYERSCENE_LAUNCH_NODE = $node.Source
    $env:LAYERSCENE_LAUNCH_ENTRY = $entry
    $env:LAYERSCENE_LAUNCH_STDOUT = $stdout
    $env:LAYERSCENE_LAUNCH_STDERR = $stderr
    $command = '/d /v:off /s /c ""%LAYERSCENE_LAUNCH_NODE%" "%LAYERSCENE_LAUNCH_ENTRY%" 1>"%LAYERSCENE_LAUNCH_STDOUT%" 2>"%LAYERSCENE_LAUNCH_STDERR%""'
    $started = Start-Process -FilePath $env:ComSpec -ArgumentList $command -WorkingDirectory $ProjectRoot -WindowStyle Hidden -PassThru
    Write-Host '正在启动叠境服务…'
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 250
        $status = Get-EditorStatus
        if ($status.Kind -eq 'running') {
            if ($restartLocation) {
                $location = Get-EditorLocation $status
                if ($location.status -ne 'ready' -or $location.currentDirectory -ne $restartLocation.currentDirectory -or
                    $location.source -ne $restartLocation.source) {
                    throw '重启后的工程目录或配置来源与原服务不同，请核对数据位置。'
                }
            }
            Open-Editor; exit 0
        }
        if ($started.HasExited) { break }
    }
    throw "服务尚未就绪。请查看日志：$stderr 和 $stdout；再次运行会先核对现有服务，不会重复启动。"
} catch {
    Write-Host ('操作未完成：' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
