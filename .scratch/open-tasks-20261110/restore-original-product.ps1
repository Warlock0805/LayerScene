$ErrorActionPreference='Stop'
$taskRoot='E:\LayerScene'
$taskPrevious=Get-Content -Raw -LiteralPath (Join-Path $taskRoot '.scratch\open-tasks-20261110\product-restart-11.json') | ConvertFrom-Json
$taskExpiry=Get-Content -Raw -LiteralPath (Join-Path $taskRoot '.scratch\open-tasks-20261110\p12-change-order-expiry-05.json') | ConvertFrom-Json
if(-not $taskExpiry.value.operation.expired){throw '原单尚未确认到期，停止恢复'}
$taskSaved=Get-Content -Raw -LiteralPath (Join-Path $taskRoot '.scratch\open-tasks-20261110\p12-save-before-original-environment.response.json') | ConvertFrom-Json
if($taskSaved.status -ne 200 -or $taskSaved.value.id -ne '28bf0b54-8730-45cf-ba04-34c97690a9ca'){throw 'P12工程保存未确认'}
$taskProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$($taskPrevious.pid)"
if(-not $taskProcess -or $taskProcess.Name -ne 'node.exe' -or $taskProcess.CommandLine -notmatch 'src[\\/]editor[\\/]start\.js'){throw '产品进程不匹配'}
$taskListeners=@(Get-NetTCPConnection -LocalPort 4325 -State Listen)
if($taskListeners.Count -ne 1 -or $taskListeners[0].OwningProcess -ne $taskPrevious.pid){throw '固定端口归属不匹配'}
if($env:LAYERSCENE_EDITOR_ROOT){throw '当前存在工程根覆盖，先核对原启动环境'}
$taskReceipt=Join-Path $taskRoot '.scratch\open-tasks-20261110\product-restart-12.json'
if(Test-Path -LiteralPath $taskReceipt){throw '恢复已有回执，只核对原进程'}
Stop-Process -Id $taskPrevious.pid
$env:LOCALAPPDATA='C:\Users\Administrator\AppData\Local'
$taskNew=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'src/editor/start.js' -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskRoot '.scratch\open-tasks-20261110\product-12.log') -RedirectStandardError (Join-Path $taskRoot '.scratch\open-tasks-20261110\product-12-error.log') -PassThru
$taskState=[ordered]@{at=[DateTime]::UtcNow.ToString('o');sourceCommit=(git -C $taskRoot rev-parse HEAD);pid=$taskNew.Id;address='http://127.0.0.1:4325/';reason='保存P12现场后恢复原产品环境';localAppData=$env:LOCALAPPDATA;dataRoot='E:\LayerScene\.runtime\editor-projects';independentCodexEnvironment=$false;p12Preserved=$true;originalOperationExpired=$true}
$taskState|ConvertTo-Json -Depth 10|Set-Content -LiteralPath $taskReceipt -Encoding utf8
$taskState|ConvertTo-Json -Compress
