param(
 [Parameter(Mandatory=$true)][string]$Exe,
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$OldVersion,
 [ValidateSet('Install','Upgrade')][string]$Phase,
 [int]$Port=4325,
 [switch]$Live,
 [switch]$Unavailable
)
# 每一轮由独立的 PowerShell 进程加载对应 EXE，避免同名程序集复用。
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$Root=[IO.Path]::GetFullPath($Root)
$env:CODEX_HOME=Join-Path $Root 'codex'
$env:LOCALAPPDATA=Join-Path $Root 'local'
$env:TEMP=Join-Path $Root 'tmp'
$env:TMP=$env:TEMP
$env:LAYERSCENE_EDITOR_ROOT=$null
$marker=Join-Path $Root 'test-installation'
if($Phase -eq 'Install'){
 if(Test-Path -LiteralPath $Root){throw 'Expected a new test directory'}
 New-Item -Type Directory $Root,$env:CODEX_HOME,$env:LOCALAPPDATA,$env:TEMP | Out-Null
 [IO.File]::WriteAllText($marker,$OldVersion)
}
if([IO.File]::ReadAllText($marker) -ne $OldVersion){throw 'Wrong test directory'}
Set-Location -LiteralPath $Root
[void][Reflection.Assembly]::LoadFrom($Exe)
$cli=[Installer]::FindCodex()
$setup=[Installer]::new($env:LOCALAPPDATA,[Action[string]]{param($s) Write-Host $s})
$setup.ConfirmDownload=[Func[bool]]{throw 'Missing test CLI'}
$version=([Diagnostics.FileVersionInfo]::GetVersionInfo($Exe)).FileVersion -replace '\.0$',''
if($Phase -eq 'Install'){
 if($version -ne $OldVersion -or !$setup.Install()){throw 'Initial install failed'}
 return
}
$base=Join-Path $env:LOCALAPPDATA 'LayerScene'
$cache=Join-Path $env:CODEX_HOME 'plugins\cache\layerscene-local\layerscene'
$projectPath=Join-Path $base 'projects'
if($OldVersion -eq '0.1.31'){$projectPath=Join-Path $Root 'custom'}
$utf8=[Text.UTF8Encoding]::new($false)
$id=[guid]::NewGuid().ToString()
$data=Join-Path $projectPath $id
[IO.File]::WriteAllText((Join-Path $base 'data-location.json'),(@{schemaVersion=1;directory=$projectPath}|ConvertTo-Json),$utf8)
$project=@{schemaVersion=1;id=$id;name='test';pages=@(@{name='a';id=[guid]::NewGuid().ToString();width=100;height=100;instances=@()});components=@();versions=@();revision=2;visualDrafts=@{requests=@(@{status='completed';budget=4;usedCalls=2;remainingCalls=2})}}
function Initialize-ExampleProject {
 New-Item -Type Directory $data | Out-Null
 [IO.File]::WriteAllText((Join-Path $data 'project.json'),($project|ConvertTo-Json -Depth 8),$utf8)
 [IO.File]::WriteAllText((Join-Path $data 'material.bin'),'untouched',$utf8)
}
function Get-TreeDigest([string]$Folder) {
 $sha=[Security.Cryptography.SHA256]::Create()
 try {
  (Get-ChildItem -LiteralPath $Folder -File -Recurse -Force | Sort-Object FullName | ForEach-Object {
   $_.FullName.Substring($Folder.Length)+[Convert]::ToBase64String($sha.ComputeHash([IO.File]::ReadAllBytes($_.FullName)))
  }) -join ','
 }finally{$sha.Dispose()}
}
$url="http://127.0.0.1:$Port/"
$probe=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
try{$probe.Start()}finally{$probe.Stop()}
try{
 # 冷启动验收先在配置存在而工程盘未就绪的情况下启动历史正式版。
 # 仅在本轮独立目录中创建合成工程，模拟磁盘恢复。旧进程仍保留原不可用状态。
 if(Test-Path -LiteralPath $projectPath){throw 'Expected new test project location'}
 if($Live){
  Initialize-ExampleProject
 }
 $before=if($Live){Get-TreeDigest $projectPath}
 $old=Join-Path $cache $OldVersion
 $entry=if($Unavailable -or $Live){'"'+(Join-Path $old 'app\src\editor\start.js')+'"'}else{'app/src/editor/start.js'}
 function Start-TestLegacyEditor {
  $service=Start-Process -FilePath (Join-Path $old 'runtime\node\node.exe') -ArgumentList $entry -WorkingDirectory $old -PassThru -WindowStyle Hidden
  $ready=$false
  for($i=0;$i -lt 40 -and !$service.HasExited;$i++){
   Start-Sleep -Milliseconds 500
   try{$ready=(Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).Headers['X-LayerScene-Version'] -eq $OldVersion}catch{}
   if($ready){break}
  }
  if(!$ready){throw 'Old service failed'}
  return $service
 }
 $service=Start-TestLegacyEditor
 if(!$Live){
  $page=Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5
  if($page.Content -notmatch 'name="editor-token" content="([^"]+)"'){throw 'Missing service token'}
  $headers=@{'X-LayerScene-Token'=$Matches[1]}
  $health=Invoke-RestMethod -Uri ($url+'api/data-location') -Headers $headers
  if($health.status -ne 'unavailable'){throw 'Expected unavailable location'}
  try{
   [void](Invoke-WebRequest -UseBasicParsing -Uri ($url+'api/projects') -Headers $headers)
   throw 'Expected HTTP 503'
  }catch{if([int]$_.Exception.Response.StatusCode -ne 503){throw}}
  if($Unavailable){
   if($setup.Detect() -ne $OldVersion){throw 'Wrong original version'}
   try{[void]$setup.Install();throw 'Missing directory accepted'}catch{
    if($_.Exception.Message -notmatch '工程目录|数据位置' -or $_.Exception.Message -match '签名、版本和兼容性失败'){throw}
   }
   if($service.HasExited -or (Test-Path $projectPath)){throw 'Original service or location lost'}
   Write-Host "PASS $OldVersion unavailable disk protected without reporting signature failure"
  }
  Initialize-ExampleProject
  $before=Get-TreeDigest $projectPath
  if($Unavailable){
   $batch=Join-Path $data '.creative-batches'
   [void](New-Item -Type Directory -Path $batch)
   $scope=[ordered]@{batchId=$id;projectId=$id}
   $sha=[Security.Cryptography.SHA256]::Create()
   try{$digest=[BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes(($scope|ConvertTo-Json -Compress)))).Replace('-','').ToLowerInvariant()}
   finally{$sha.Dispose()}
   $file=Join-Path $batch "$id.json"
   foreach($status in 'unknown','running'){
    $record=@{scope=$scope;hash=$digest;paused=$true;progress=@{A=@{state=$status}}}|ConvertTo-Json -Compress -Depth 5
    [IO.File]::WriteAllText($file,$record,$utf8)
    $protected=Get-TreeDigest $projectPath
    if($setup.Detect() -ne $OldVersion){throw 'Wrong version for receipt test'}
    try{[void]$setup.Install();throw 'Pending batch accepted'}catch{
     if($_.Exception.Message -notmatch '在途任务或未知回执'){throw}
    }
    if($service.HasExited -or (Get-TreeDigest $projectPath) -ne $protected -or
       @(Get-ChildItem -LiteralPath "$base\updates" -Directory -Filter 'switch-*').Count){throw 'Pending batch state changed'}
    Write-Host "PASS $OldVersion 503 blocks $status before backup and stop"
    Remove-Item -LiteralPath $file
   }
  }
  if(!$Unavailable){
   if($setup.Detect() -ne $OldVersion){throw 'Wrong version for recovery'}
   try{[void]$setup.Install();throw 'Expected source protection'}catch{
    if($_.Exception.Message -notmatch '启动路径不符' -or $_.Exception.Message -match '签名、版本和兼容性失败'){throw}
   }
  }
  if($service.HasExited -or $service.MainModule.FileName -ne (Join-Path $old 'runtime\node\node.exe') -or
    (Get-TreeDigest $projectPath) -ne $before -or
    @(Get-ChildItem (Join-Path $base 'updates') -Directory -Filter 'switch-*' -ErrorAction SilentlyContinue).Count){throw 'Unsafe recovery'}
  if(!$Unavailable){
   # 启动参数不符时不能代替用户结束进程。仅在此冷启动用例回收测试进程。
   Stop-Process -InputObject $service -ErrorAction Stop
   if(!$service.WaitForExit(10000)){throw 'Test editor did not stop'}
   Write-Host "PASS $OldVersion unavailable 503: protected unverified process, original project and backups"
   if($OldVersion -eq '0.1.31'){
    # 旧画布重启后无法接续上次的拷贝。安装器必须保留检查点和备份直到旧服务退出。
    $market=@(Get-ChildItem -LiteralPath "$base\markets" -Directory -Filter "$version-*")
    if($market.Count -ne 1){throw 'Expected one extracted target market'}
    node "$PSScriptRoot\windows-before-handoff.mjs" $Root $projectPath $market[0].FullName $old
    if($LASTEXITCODE -ne 0){throw 'Could not prepare the isolated handoff fixture'}
    $backup=Join-Path $base 'updates\switch-abc123'
    $markers=@(Get-ChildItem -LiteralPath "$base\updates" -File -Filter 'legacy-*.json')
    if($markers.Count -ne 1){throw 'Expected one original backup checkpoint'}
    $checkpoint=(Get-FileHash -LiteralPath $markers[0].FullName).Hash
    $service=Start-TestLegacyEditor
    $livePage=Invoke-WebRequest -UseBasicParsing -Uri $url
    if($livePage.Content -notmatch 'name="editor-token" content="([^"]+)"'){throw 'Expected a live editor token'}
    $health=Invoke-RestMethod -Uri ($url+'api/data-location') -Headers @{'X-LayerScene-Token'=$Matches[1]}
    if($health.status -ne 'ready'){throw 'Expected the old editor to reopen normally'}
    if($setup.Detect() -ne $OldVersion){throw 'Wrong version after backup'}
    try{[void]$setup.Install();throw 'Started a duplicate operation'}catch{
     if($_.Exception.Message -notmatch '上次升级的备份'){throw}
    }
    if($service.HasExited -or $service.MainModule.FileName -ne (Join-Path $old 'runtime\node\node.exe') -or
       (Get-FileHash -LiteralPath $markers[0].FullName).Hash -ne $checkpoint -or
       (Get-TreeDigest "$backup\projects") -ne $before -or
       @(Get-ChildItem -LiteralPath "$base\updates" -Directory -Filter 'switch-*').Count -ne 1){throw 'Changed prior checkpoint, service or backup'}
    Stop-Process -InputObject $service -ErrorAction Stop
    if(!$service.WaitForExit(10000)){throw 'Test editor did not stop after checkpoint test'}
    Write-Host 'PASS 0.1.31 restarted old editor kept the pending backup and original checkpoint'
   }
  }
 }
 if($setup.Detect() -ne $OldVersion){throw 'Wrong installed version'}
 if($Live){
  $setup.ConfirmEditorRestart=[Func[bool]]{return $false}
  try{[void]$setup.Install();throw 'Restart without confirmation'}catch{
   if($_.Exception.Message -notmatch '已保留原服务'){throw}
  }
  if($service.HasExited -or (Get-TreeDigest $projectPath) -ne $before){throw 'Cancellation changed service or project'}
  Write-Host 'PASS declined restart preserved editor and project'
  $setup.ConfirmEditorRestart=[Func[bool]]{return $true}
 }
 [void]$setup.Install()
 $state=& $cli plugin list --marketplace layerscene-local --json | ConvertFrom-Json
 if($state.installed[0].version -ne $version -or !$setup.Upgraded){throw 'Wrong target version'}
 node "$PSScriptRoot\windows-mcp-registration.mjs" $cli $version
 if($LASTEXITCODE){throw 'MCP registration failed after upgrade'}
 if((Get-TreeDigest $projectPath) -ne $before){throw 'Project tree changed'}
 $response=Invoke-WebRequest -UseBasicParsing -Uri $url
 if($response.Headers['X-LayerScene-Version'] -ne $version){throw 'Wrong service'}
 $backups=@(Get-ChildItem (Join-Path $base 'updates') -Directory -Filter 'switch-*')
 if($backups.Count -ne 1 -or (Get-TreeDigest (Join-Path $backups[0].FullName 'projects')) -ne $before){throw 'Backup mismatch'}
 function Stop-TestEditor {
  $expected=Join-Path $cache "$version\runtime\node\node.exe"
  $listeners=@(& "$env:SystemRoot\System32\netstat.exe" -ano -p TCP | Where-Object {
   $_ -match "^\s*TCP\s+127\.0\.0\.1:$Port\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$"
  })
  if($listeners.Count -ne 1){throw 'Could not identify the isolated listener'}
  $editor=Get-Process -Id ([int]($listeners[0].Trim() -split '\s+')[-1])
  if($editor.MainModule.FileName -ne $expected){throw ('Unexpected editor process '+$editor.MainModule.FileName+' expected '+$expected)}
  $editor.Kill()
  $editor.WaitForExit()
 }
 if($Unavailable){
  if(!$service.HasExited){throw 'Old editor still running'}
  Write-Host "PASS $OldVersion 503 live recovery -> $version on 4325, verified inputs, backup and project, no manual restart"
  return
 }
 $folder=$backups[0].FullName
 if($backup -and $folder -ne $backup){throw 'Original backup was not reused'}
 if($backup){Write-Host 'PASS 0.1.31 rechecked and reused the same backup after exit'}
 $finished=Join-Path $folder 'finished.json'
 $active=Join-Path $base 'updates\active.json'
 function Resume-TestUpgrade {
  Stop-TestEditor
  [IO.File]::Move($finished,$active)
  if($setup.Detect() -ne '待恢复'){throw 'Missed interrupted upgrade'}
  [void]$setup.Install()
  $response=Invoke-WebRequest -UseBasicParsing -Uri $url
  if($response.Headers['X-LayerScene-Version'] -ne $version -or (Test-Path $active) -or
     @(Get-ChildItem (Join-Path $base 'updates') -Directory -Filter 'switch-*').Count -ne 1 -or
     (Get-TreeDigest $projectPath) -ne $before){throw 'Interrupted installation recovery failed'}
 }
 # 复用旧版在线或离线交接的真实记录，模拟复验后、活动记录归档前中断。
 Resume-TestUpgrade
 Write-Host "PASS recovery $OldVersion live=$Live"
 if($Live -and $OldVersion -eq '0.1.29'){
  # 模拟旧版计划迁移完毕，但尚未写入执行记录就再次中断。
  [IO.File]::Move((Join-Path $folder 'executing.json'),(Join-Path $folder 'test-executing.json'))
  Resume-TestUpgrade
  Write-Host 'PASS 0.1.29 repeated recovery'
 }
 if(!$Live -or $OldVersion -eq '0.1.31'){
  # 在新版安装完成后模拟失败回退中断。复用同一份已核实的计划、安装和工程备份。
  Stop-TestEditor
  $receipt=Join-Path $backups[0].FullName 'switch.json'
  $progress=[IO.File]::ReadAllText($receipt)|ConvertFrom-Json
  if($OldVersion -eq '0.1.29'){
   # 只在上述全新验收目录内保留一份移出的运行文件，模拟未写完的新版缓存。
   $entry=Join-Path $cache "$version\server.mjs"
   $sandbox=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
   if(!(Resolve-Path $entry).Path.StartsWith($sandbox,[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected test cache'}
   [IO.File]::Move($entry,(Join-Path $folder 'test-server.mjs'))
   $progress.phase='启动'
  }else{
   $progress.phase='恢复'
   if($Live){
    # 模拟尚未登记回退时就中断，保留所有移出的验收文件。
    $progress.phase='安装'
    $progress.installed=$null
    $sandbox=(Resolve-Path -LiteralPath $Root).ProviderPath.TrimEnd('\')+'\'
    $installed=(Resolve-Path -LiteralPath (Join-Path $cache $version)).ProviderPath
    $source=(Resolve-Path -LiteralPath (Join-Path $base "updates\markets\$version\layerscene\server.mjs")).ProviderPath
    foreach($item in $installed,$source,$folder){
     if(!$item.StartsWith($sandbox,[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected test path'}
     for($path=$item;$path.Length -ge $sandbox.Length;$path=Split-Path -Parent $path){
      if((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected test link'}
     }
    }
    Move-Item -LiteralPath $installed -Destination (Join-Path $folder 'test-new-cache')
    Move-Item -LiteralPath $source -Destination (Join-Path $folder 'test-market-server.mjs')
   }
  }
  $progress.editor=$null
  [IO.File]::WriteAllText($receipt,($progress|ConvertTo-Json -Depth 10),$utf8)
  [IO.File]::Move($finished,$active)
  if($setup.Detect() -ne '待恢复'){throw 'Missed interrupted rollback'}
  try{[void]$setup.Install();throw 'Unexpected upgrade after rollback'}catch{
   if($_.Exception.GetBaseException().Message -notmatch '已恢复原来源和兼容副本'){throw}
  }
  $response=Invoke-WebRequest -UseBasicParsing -Uri $url
  $restored=[IO.File]::ReadAllText($receipt)|ConvertFrom-Json
  if($response.Headers['X-LayerScene-Version'] -ne $OldVersion -or (Test-Path $active) -or
     $restored.phase -ne '已回退' -or !$restored.rollback.ok -or !(Test-Path (Join-Path $restored.recoveryRoot "$id\project.json")) -or
     @(Get-ChildItem (Join-Path $base 'updates') -Directory -Filter 'switch-*').Count -ne 1 -or
     (Get-TreeDigest $projectPath) -ne $before){throw 'Rollback recovery failed'}
  Write-Host "PASS rollback $OldVersion live=$Live"
  # 兼容副本已在运行，但进程在归档活动回执前退出。接续时应复用该副本并保护原目录。
  $restoredRoot=$restored.recoveryRoot
  $protected=Get-TreeDigest $restoredRoot
  $owner=@(Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object {$_.MainModule.FileName -eq (Join-Path $cache "$OldVersion\runtime\node\node.exe")})
  if($owner.Count -ne 1){throw 'Expected a single verified rollback service'}
  [IO.File]::Move($finished,$active)
  if($setup.Detect() -ne '待恢复'){throw 'Missed the running rollback service'}
  try{[void]$setup.Install();throw 'Unexpected upgrade after resuming rollback'}catch{
   if($_.Exception.GetBaseException().Message -notmatch '已恢复原来源和兼容副本'){throw}
  }
  $again=[IO.File]::ReadAllText($receipt)|ConvertFrom-Json
  if($owner[0].HasExited -or (Test-Path $active) -or $again.recoveryRoot -ne $restoredRoot -or
     $again.phase -ne '已回退' -or (Get-TreeDigest $restoredRoot) -ne $protected -or
     (Get-TreeDigest $projectPath) -ne $before){throw 'Running compatibility copy was not preserved'}
  Write-Host "PASS running rollback $OldVersion live=$Live"
  if($Live){Write-Host 'PASS interrupted installation without the new cache and market file'}
 }
 Write-Host "PASS $OldVersion -> $version"
}finally{
 $expected=@($version,$OldVersion) | ForEach-Object {Join-Path $cache "$_\runtime\node\node.exe"}
 Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.MainModule.FileName -in $expected } | Stop-Process
}
