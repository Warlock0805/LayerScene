param(
  [Parameter(Mandatory)][ValidateSet('fixture','original')][string]$Profile,
  [Parameter(Mandatory)][int]$PreviousPid,
  [Parameter(Mandatory)][ValidatePattern('^p12-successor-save-[\w-]+\.json$')][string]$SaveReceipt,
  [Parameter(Mandatory)][ValidatePattern('^product-restart-[0-9]+$')][string]$Receipt
)
$ErrorActionPreference='Stop'
$root='E:\LayerScene'
$base=Join-Path $root '.scratch\open-tasks-20261110'
$fixture=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $base 'p12-fixture-prepared.json') | ConvertFrom-Json
$saved=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $base $SaveReceipt) | ConvertFrom-Json
if($saved.status -ne 200 -or $saved.value.id -ne $fixture.projectId -or -not $saved.value.revision){throw 'P12工程保存未确认'}
$process=Get-CimInstance Win32_Process -Filter "ProcessId=$PreviousPid"
$listeners=@(Get-NetTCPConnection -LocalPort 4325 -State Listen)
if($process.Name -ne 'node.exe' -or $process.CommandLine -notmatch 'src[\\/]editor[\\/]start\.js' -or $listeners.Count -ne 1 -or $listeners[0].OwningProcess -ne $PreviousPid){throw '当前固定产品进程不符'}
if($env:LAYERSCENE_EDITOR_ROOT){throw '存在工程根覆盖，停止切换'}
$out=Join-Path $base "$Receipt.json"
if(Test-Path -LiteralPath $out){throw '已有启动回执，只核对现有进程'}
Stop-Process -Id $PreviousPid
if($Profile -eq 'fixture'){$env:LOCALAPPDATA=$fixture.localAppData; $dataRoot=$fixture.dataRoot}
else{$env:LOCALAPPDATA='C:\Users\Administrator\AppData\Local'; $dataRoot=Join-Path $root '.runtime\editor-projects'}
$next=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'src/editor/start.js' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $base "$Receipt.stdout.log") -RedirectStandardError (Join-Path $base "$Receipt.stderr.log") -PassThru
$state=[ordered]@{at=[DateTime]::UtcNow.ToString('o');sourceCommit=(git -C $root rev-parse HEAD);previousPid=$PreviousPid;pid=$next.Id;address='http://127.0.0.1:4325/';profile=$Profile;localAppData=$env:LOCALAPPDATA;dataRoot=$dataRoot;independentCodexEnvironment=$false;savedProjectId=$fixture.projectId;savedRevision=$saved.value.revision}
$state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $out -Encoding utf8
$state | ConvertTo-Json -Compress
