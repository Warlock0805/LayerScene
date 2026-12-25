param(
    [Parameter(Mandatory=$true)][string]$Zip,
    [Parameter(Mandatory=$true)][string]$Fingerprint
)
$ErrorActionPreference='Stop'
if($Fingerprint -cnotmatch '^[0-9a-f]{64}$'){throw '请提供已独立核对的公钥指纹'}
$source=(Resolve-Path -LiteralPath $Zip).Path
$output=Join-Path (Split-Path -LiteralPath $source) 'LayerScene-release.json'
if(Test-Path -LiteralPath $output){throw '已有签名清单，请使用新的发行目录'}
$keyPath=Join-Path $env:USERPROFILE '.layerscene-signing\Warlock0805-LayerScene.ed25519.dpapi'
$raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyPath),$null,'CurrentUser')
try {
    $encoded=[Convert]::ToBase64String($raw)
    $pin=$encoded | node -e "const c=require('node:crypto'),key=c.createPrivateKey({key:Buffer.from(require('node:fs').readFileSync(0,'utf8').trim(),'base64'),format:'der',type:'pkcs8'}); console.log(c.createHash('sha256').update(c.createPublicKey(key).export({format:'der',type:'spki'})).digest('hex'))"
    if($LASTEXITCODE -or $pin -cne $Fingerprint){throw '当前签名密钥与预期指纹不符'}
    @('-----BEGIN PRIVATE KEY-----',$encoded,'-----END PRIVATE KEY-----') | node (Join-Path $PSScriptRoot 'sign-plugin-market.mjs') $source $output
    if($LASTEXITCODE){throw '签名未完成，请核对原始市场包及签名环境'}
} finally {
    [Array]::Clear($raw,0,$raw.Length)
    $encoded=$null
}
