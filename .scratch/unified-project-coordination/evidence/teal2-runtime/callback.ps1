param([Parameter(Mandatory=$true)][string]$RequestPath)
$ErrorActionPreference='Stop'
$e=Get-Content -LiteralPath 'C:\Users\Administrator\AppData\Local\LayerScene\.upc-acceptance\teal2-image-envelope.json' -Raw | ConvertFrom-Json
$b=Get-Content -LiteralPath $RequestPath -Raw
$r=Invoke-WebRequest -Uri $e.callback.url -Method Post -Headers @{Authorization=('Bearer '+$e.callback.token)} -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($b))
$dest=$RequestPath.Replace('.request.json','.response.json')
[IO.File]::WriteAllText($dest,$r.Content)
$j=$r.Content | ConvertFrom-Json
@{httpStatus=$r.StatusCode;path=$dest;application=$j.application;execution=$j.execution}|ConvertTo-Json -Depth 30 -Compress
