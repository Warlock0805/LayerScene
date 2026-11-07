param(
  [Parameter(Mandatory=$true)][int]$ExpectedProcess,
  [Parameter(Mandatory=$true)][string]$SavedEvidence
)
$ErrorActionPreference = 'Stop'
$upcWorkspace = 'E:\LayerScene'
if ((Get-Location).Path -ne $upcWorkspace) { throw '请在专项工程根目录运行' }
$upcSaved = Get-Content -LiteralPath $SavedEvidence -Raw | ConvertFrom-Json
if (((Get-Date).ToUniversalTime() - [datetime]$upcSaved.capturedAt).TotalSeconds -gt 120) { throw '保存核对已超过两分钟' }
foreach ($upcProject in $upcSaved.projects) {
  if ($upcProject.open -and ($upcProject.editorDirty -or -not $upcProject.contentMatchesDisk)) { throw '保留未保存工程，停止服务切换' }
}
$upcMain = Get-Content -LiteralPath 'E:\LayerScene\.runtime\editor-projects\dc7daf79-1057-486a-8633-ed49b722933c\project.json' -Raw | ConvertFrom-Json
$upcViolet = $upcMain.componentImageCoordination.images | Where-Object { $_.id -eq '8363608c-6a0f-4dd4-aaae-3e8d7a129d79' }
if (-not $upcViolet.receipt.workflowEnded -or $upcViolet.owner.state -ne 'released') { throw '紫晶原任务尚未结束，保留当前服务' }
if (@($upcMain.componentGeneration.tasks | Where-Object { $_.inFlight }).Count -gt 0) { throw '主专项尚有在途调用，保留当前服务' }
$upcPrior = Get-Content -LiteralPath 'C:\Users\Administrator\AppData\Local\LayerScene\.upc-acceptance\real-host-connection-before-offline.json' -Raw | ConvertFrom-Json
$upcHash = [System.Security.Cryptography.SHA256]::Create()
function Get-UpcDigest([string]$Value) { return ([BitConverter]::ToString($upcHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value)))).Replace('-','').ToLowerInvariant() }
$upcCurrentPipe = $env:CODEX_APP_TOOLS_PIPE_PATH
if (-not $upcCurrentPipe -or -not $upcPrior.pipe.StartsWith('\\.\pipe\')) { throw '缺少真实本机宿主连接' }
if ((Get-UpcDigest $upcPrior.pipe) -ne $upcPrior.pipeSha256) { throw '原连接字节摘要不符' }
if ((Get-UpcDigest $upcCurrentPipe) -eq $upcPrior.pipeSha256) { throw '宿主连接尚未变化，不构造离线场景' }
$upcOwners = @(Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 4325 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -Unique
if ($ExpectedProcess -eq 0) {
  if ($upcOwners) { throw '4325仍有产品服务，先核对实际进程' }
} else {
  if ($upcOwners.Count -ne 1 -or $upcOwners[0] -ne $ExpectedProcess) { throw '产品进程不符合指定记录' }
  $upcProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$ExpectedProcess"
  if ($upcProcess.Name -ne 'node.exe' -or $upcProcess.CommandLine -notmatch 'src[\\/]editor[\\/]start.js') { throw '目标不是已核对的产品服务' }
  Stop-Process -Id $ExpectedProcess
}
$upcStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$upcPrefix = Join-Path $upcWorkspace ".scratch\unified-project-coordination\execution\service-stale-$upcStamp"
try {
  $env:CODEX_APP_TOOLS_PIPE_PATH = $upcPrior.pipe
  $env:LAYERSCENE_RESPONSE_TIMEOUT_MS = '900000'
  $upcNext = Start-Process -FilePath 'node' -ArgumentList @('src/editor/start.js') -WorkingDirectory $upcWorkspace -WindowStyle Hidden -RedirectStandardOutput "$upcPrefix.out.log" -RedirectStandardError "$upcPrefix.err.log" -PassThru
} finally { $env:CODEX_APP_TOOLS_PIPE_PATH = $upcCurrentPipe }
$upcRecord = [ordered]@{startedAt=(Get-Date).ToUniversalTime().ToString('o');pid=$upcNext.Id;sourceHead=(git rev-parse HEAD).Trim();url='http://127.0.0.1:4325/';dataRoot=$upcSaved.dataRoot;previousSavedEvidence=(Resolve-Path -LiteralPath $SavedEvidence).Path;connectionMode='previous-real-host-connection';previousPipeSha256=$upcPrior.pipeSha256;currentPipeSha256=(Get-UpcDigest $upcCurrentPipe);scope='真实宿主重开后恢复上次原连接以验收真实不可达提示；未伪造端点或改变持久认证及账本';stdout="$upcPrefix.out.log";stderr="$upcPrefix.err.log"}
$upcRecord | ConvertTo-Json | Set-Content -LiteralPath "$upcPrefix.json" -Encoding utf8
$upcRecord | ConvertTo-Json
