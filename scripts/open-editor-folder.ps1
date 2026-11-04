$ErrorActionPreference = 'Stop'
$target = [IO.Path]::GetFullPath($env:LAYERSCENE_OPEN_FOLDER).TrimEnd('\')
if (-not [IO.Directory]::Exists($target)) { throw 'Target directory does not exist' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LayerSceneFolderWindow {
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
}
'@
$shell = New-Object -ComObject Shell.Application
for ($attempt = 0; $attempt -lt 32; $attempt++) {
 foreach ($window in @($shell.Windows())) {
  try {
   if (([IO.Path]::GetFullPath($window.Document.Folder.Self.Path).TrimEnd('\')) -ine $target) { continue }
   $handle = [IntPtr]$window.HWND
   if (-not [LayerSceneFolderWindow]::IsWindowVisible($handle)) { continue }
   @{opened=$true;path=$target;handle=$window.HWND} | ConvertTo-Json -Compress
   exit 0
  } catch {}
 }
 Start-Sleep -Milliseconds 200
}
throw 'No visible Explorer window at the requested folder'
