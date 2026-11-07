param(
  [Parameter(Mandatory=$true)][int]$ExpectedProcess,
  [Parameter(Mandatory=$true)][string]$SavedEvidence
)
$ErrorActionPreference = 'Stop'
$upcWorkspace = 'E:\LayerScene'
if ((Get-Location).Path -ne $upcWorkspace) { throw '请在已核对的工程根目录更新产品服务' }
$upcSnapshot = Get-Content -LiteralPath $SavedEvidence -Raw | ConvertFrom-Json
if (((Get-Date).ToUniversalTime() - [datetime]$upcSnapshot.capturedAt).TotalSeconds -gt 120) { throw '保存核对证据已超过两分钟，请先重新保存与核对' }
foreach ($upcProject in $upcSnapshot.projects) {
  if ($upcProject.open -and ($upcProject.editorDirty -or -not $upcProject.contentMatchesDisk)) { throw '尚有未保存工程，保留当前服务' }
}
$upcOwner = @(Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 4325 -State Listen).OwningProcess | Select-Object -Unique
if ($upcOwner.Count -ne 1 -or $upcOwner[0] -ne $ExpectedProcess) { throw '当前产品端口进程与记录不符，停止更新' }
$upcProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$ExpectedProcess"
if ($upcProcess.Name -ne 'node.exe' -or $upcProcess.CommandLine -notmatch 'src[\\/]editor[\\/]start.js') { throw '当前进程不是已核对的编辑器服务' }
$upcHead = (git rev-parse HEAD).Trim()
$upcStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$upcPrefix = Join-Path $upcWorkspace ".scratch\unified-project-coordination\execution\service-$upcStamp"
Stop-Process -Id $ExpectedProcess
$env:LAYERSCENE_RESPONSE_TIMEOUT_MS = '900000'
$upcNext = Start-Process -FilePath 'node' -ArgumentList @('src/editor/start.js') -WorkingDirectory $upcWorkspace -WindowStyle Hidden -RedirectStandardOutput "$upcPrefix.out.log" -RedirectStandardError "$upcPrefix.err.log" -PassThru
$upcRecord = [ordered]@{startedAt=(Get-Date).ToUniversalTime().ToString('o');pid=$upcNext.Id;sourceHead=$upcHead;url='http://127.0.0.1:4325/';dataRoot=$upcSnapshot.dataRoot;previousSavedEvidence=(Resolve-Path -LiteralPath $SavedEvidence).Path;stdout="$upcPrefix.out.log";stderr="$upcPrefix.err.log"}
$upcRecord | ConvertTo-Json | Set-Content -LiteralPath "$upcPrefix.json" -Encoding utf8
$upcRecord | ConvertTo-Json
