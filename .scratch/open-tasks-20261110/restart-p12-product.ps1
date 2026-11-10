$ErrorActionPreference='Stop'
$taskRoot='E:\LayerScene'
$taskReceipt=Join-Path $taskRoot '.scratch\open-tasks-20261110\product-restart-10.json'
$taskPrevious=Get-Content -Raw -LiteralPath $taskReceipt | ConvertFrom-Json
$taskProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$($taskPrevious.pid)"
if(-not $taskProcess -or $taskProcess.Name -ne 'node.exe' -or $taskProcess.CommandLine -notmatch 'src[\\/]editor[\\/]start\.js'){throw '原产品进程不匹配，停止重开'}
$taskListeners=@(Get-NetTCPConnection -LocalPort 4325 -State Listen)
if($taskListeners.Count -ne 1 -or $taskListeners[0].OwningProcess -ne $taskPrevious.pid){throw '固定端口归属不匹配'}
$taskSaved=Get-Content -Raw -LiteralPath (Join-Path $taskRoot '.scratch\open-tasks-20261110\p12-save-before-handoff-update.response.json') | ConvertFrom-Json
if($taskSaved.status -ne 200 -or $taskSaved.value.id -ne '28bf0b54-8730-45cf-ba04-34c97690a9ca'){throw '独立工程尚未保存'}
$taskNewReceipt=Join-Path $taskRoot '.scratch\open-tasks-20261110\product-restart-11.json'
if(Test-Path -LiteralPath $taskNewReceipt){throw '本次重开已有回执，核对原进程'}
Stop-Process -Id $taskPrevious.pid
$env:LOCALAPPDATA=$taskPrevious.localAppData
$taskNew=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'src/editor/start.js' -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskRoot '.scratch\open-tasks-20261110\product-11.log') -RedirectStandardError (Join-Path $taskRoot '.scratch\open-tasks-20261110\product-11-error.log') -PassThru
$taskNewState=[ordered]@{at=[DateTime]::UtcNow.ToString('o');sourceCommit=(git -C $taskRoot rev-parse HEAD);pid=$taskNew.Id;address='http://127.0.0.1:4325/';reason='P12同原连接说明恢复入口';localAppData=$env:LOCALAPPDATA;independentCodexEnvironment=$false;originalOperationId='ff746704-ec2d-4773-b569-54b2f4988f0d'}
$taskNewState | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $taskNewReceipt -Encoding utf8
$taskNewState | ConvertTo-Json -Compress
