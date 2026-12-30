param(
 [Parameter(Mandatory=$true)][string]$Exe,
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$OldVersion,
 [ValidateSet('Install','Upgrade')][string]$Phase,
 [int]$Port=4325,
 [switch]$Live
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
 $service=Start-Process -FilePath (Join-Path $old 'runtime\node\node.exe') -ArgumentList 'app/src/editor/start.js' -WorkingDirectory $old -PassThru -WindowStyle Hidden
 $ready=$false
 for($i=0;$i -lt 40 -and !$service.HasExited;$i++){
  Start-Sleep -Milliseconds 500
  try{$ready=(Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).Headers['X-LayerScene-Version'] -eq $OldVersion}catch{}
  if($ready){break}
 }
 if(!$ready){throw 'Old service failed'}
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
  Initialize-ExampleProject
  $before=Get-TreeDigest $projectPath
  if($setup.Detect() -ne $OldVersion){throw 'Wrong version for recovery'}
  try{[void]$setup.Install();throw 'Expected service protection'}catch{
   if($_.Exception.Message -notmatch '重启 Windows'){throw}
  }
  if($service.HasExited -or $service.MainModule.FileName -ne (Join-Path $old 'runtime\node\node.exe') -or
    (Get-TreeDigest $projectPath) -ne $before -or
    @(Get-ChildItem (Join-Path $base 'updates') -Directory -Filter 'switch-*' -ErrorAction SilentlyContinue).Count){throw 'Unsafe recovery'}
  # 只结束本测试创建且路径已核实的进程，模拟用户重启后再次执行安装程序。
  Stop-Process -InputObject $service -ErrorAction Stop
  if(!$service.WaitForExit(10000)){throw 'Test editor did not stop'}
  Write-Host "PASS $OldVersion unavailable 503: protected live editor, original project and backups"
 }
 if($setup.Detect() -ne $OldVersion){throw 'Wrong installed version'}
 [void]$setup.Install()
 $state=& $cli plugin list --marketplace layerscene-local --json | ConvertFrom-Json
 if($state.installed[0].version -ne $version -or !$setup.Upgraded){throw 'Wrong target version'}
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
 $folder=$backups[0].FullName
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
