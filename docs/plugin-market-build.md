# 构建 Windows x64 叠境插件市场包

在待验提交的干净 Windows x64 工作树根目录执行。构建机需要 Git、Node.js 24 和 Windows 随附的 tar。将以下三个上游原始文件放在同一输入目录。构建程序离线核对文件名、锁定的 SHA-256、插件入口和工作流指纹，随包保留对应原版许可。

- [node-v24.22.2-win-x64.zip](https://nodejs.org/dist/v24.22.2/node-v24.22.2-win-x64.zip)，[官方摘要](https://nodejs.org/dist/v24.22.2/SHASUMS256.txt)
- [python-3.11.9-embed-amd64.zip](https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip)，[发行说明](https://www.python.org/downloads/release/python-3119/)
- [pillow-10.3.0-cp311-cp311-win_amd64.whl](https://files.pythonhosted.org/packages/0a/16/c83877524c47976f16703d2e05c363244bc1e60ab439e078b3cd046d07db/pillow-10.3.0-cp311-cp311-win_amd64.whl)，[PyPI 文件列表](https://pypi.org/project/pillow/10.3.0/#files)

在同一 PowerShell 会话中依次执行。先展开临时目录的 Windows 短路径，保证实装测试与编辑器使用同一路径核对工程位置。

```powershell
$env:TEMP = node -p "require('node:fs').realpathSync.native(require('node:os').tmpdir())"
$env:TMP = $env:TEMP
$env:LAYERSCENE_WINDOWS_INPUTS = Read-Host '原始依赖目录'
$output = Read-Host '新的输出目录'
node --test test/editor/plugin-upgrade.test.js test/editor/plugin-market-package.test.js
if ($LASTEXITCODE -ne 0) { throw '市场包测试失败' }
node scripts/build-plugin-market.mjs $env:LAYERSCENE_WINDOWS_INPUTS $output
if ($LASTEXITCODE -ne 0) { throw '市场包构建失败' }
```

保留构建输出中的提交、附件名、大小、SHA-256 和文件数。存在同名附件时改用新目录。包内 `release.json` 记录除自身外的文件。外部分发前核对第三方许可与再分发条款，在独立 Windows x64 环境按[安装与恢复说明](plugin-install-windows.md)实装，核实宿主展开 MCP 命令、当前聊天工具、固定 4325 服务和停用重装。

## 准备正式签名清单

仅限已获授权的维护者在受控签名机上操作。先确认 ZIP 来自审核过的干净提交，产品版本、提交和摘要与构建记录一致。需要独立保管的 Ed25519 私钥和通过可信渠道预先分发的公钥指纹。指纹使用公钥 DER 编码的 SPKI 字节的 SHA-256，写成 64 位十六进制。签名工具通过标准输入接收 PEM 格式的私钥，不从 Git、GitHub 或用户配置中取密钥。

在已配置 Windows DPAPI 密钥的签名机上，用原 Windows 用户运行以下命令。脚本读取 `%USERPROFILE%\.layerscene-signing\Warlock0805-LayerScene.ed25519.dpapi`，核对公钥指纹，通过标准输入向签名程序提供密钥。请在更换账号、迁移设备或重装系统前按团队密钥管理流程安全备份和测试恢复。仅复制 DPAPI 文件到其他机器无法保证恢复。

```powershell
$packages = @(Get-ChildItem -LiteralPath $output -Filter 'LayerScene-*-win-x64.zip' -File)
if ($packages.Count -ne 1) { throw '请核对唯一的市场 ZIP' }
$fingerprint = Read-Host '输入独立核对的 64 位公钥指纹'
& .\scripts\sign-windows-release.ps1 -Zip $packages[0].FullName -Fingerprint $fingerprint
```

也可在使用其他密钥管理工具的签名机上按下例操作。两种方式选用一种。禁止将私钥放入工作树、构建输入或输出目录。

```powershell
$zip = (Get-ChildItem -LiteralPath $output -Filter 'LayerScene-*-win-x64.zip' -File)
if (@($zip).Count -ne 1) { throw '请核对唯一的待签名 ZIP' }
$keyFile = Read-Host '输入授权签名机的 Ed25519 PEM 文件路径'
$manifest = Join-Path $output 'LayerScene-release.json'
Get-Content -LiteralPath $keyFile -Raw | node scripts/sign-plugin-market.mjs $zip.FullName $manifest
if ($LASTEXITCODE -ne 0) { throw '签名未完成，请核对密钥、附件和输出目录' }
```

签名工具检查市场包，签署 UTF-8 编码的 `payload` 字符串原文。核对输出的 `signingKeyId`、`tag`、`commit` 和 `assets`。签名覆盖完整 ZIP。EXE 没有 Windows 代码签名。

## 手动构建 GitHub 草稿附件

在本机完成 ZIP 签名后，核对固定公钥指纹，将 LayerScene-release.json 上传到指向同一完整提交的正式版草稿。只上传公开签名清单。选择 main 上的「构建 Windows 发布附件」，填写草稿编号和已签名 ZIP 的 SHA-256。工作流按草稿提交重新构建 ZIP，验证附件摘要和签名，嵌入清单及运行环境，再从同一提交构建离线查看器，生成包含四个文件摘要的 SHA256SUMS.txt。上传后回读五个附件逐一比对。摘要不符时停止，核对源码提交、换行和输入依赖。保留草稿，下载 EXE 在隔离环境完成安装、升级和恢复验收，另行取得发布授权。

## 制作单文件安装器

0.1.35 起，构建脚本将 `scripts/windows-session.cs` 编译为当前用户的登录启动器并嵌入安装器。安装器固定启动器摘要，启动器先核对随包 Node 和校验入口，再按发行清单核对插件缓存。通过聊天或画布切换的后续版本还需保留已验签的候选包和成功回执。发布前在隔离 Windows 用户中检查开始菜单、登录启动、重复安装及同名文件保护。用登录入口再次启动并核对工程、素材和历史任务。运行身份异常时应能从浏览器下载反馈包。

旧版启动时即返回 503 的验收应覆盖 0.1.29 和 0.1.31。分别核对磁盘缺失保护、同账号重新预检与备份、异账号原进程保留、用户点选后的 `HKCU\Software\Microsoft\Windows\CurrentVersion\RunOnce` 记录。复验登录前修改工程目录会暂停续办，原凭证不可重复使用。模拟执行登录命令和真实登录分别记录。

若经授权同版本重打安装器，先归档初版的四个附件及发布记录。仅重打安装器时，新旧市场包的运行文件和兼容性必须一致。用原签名清单重新验证初版 ZIP，检查已登记但未完成安装、同版修复和画布更新中断时的恢复。向已下载初版的用户提供新 EXE 摘要。

0.1.35 的修复版同时调整了 Windows 首次初始化时发布配置和工程标记的方式。与首版 `d3db3a9d` 逐项对照，除 `release.json` 和 `layerscene/app/src/editor/data-location.js` 外所有文件必须逐字节相同，兼容性保持一致。此例外只适用于已验签的首版 ZIP `ff766ac18359390178be12ee762caa59059bc4abc23e860c92dbbe35db8381ef`。首次安装和仅留下预检证明的升级使用修复版。已登记的首版、已落盘的切换目标和正在交接的首版按原清单继续，保留原配置和签名证明。分别核验两版的登录入口、备份及中断接续，拒绝混用文件。

安装器嵌入[许可声明](../scripts/codex-cli-notices.txt)。只有本机命令不可用且用户同意时，才下载 [Codex CLI 0.180.0 Windows x64 原始归档](https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-win32-x64.tgz)。升级依赖时更新 `scripts/windows-installer.cs` 中的版本、归档大小、SHA-512 和程序 SHA-256，核对 [OpenAI Codex](https://github.com/openai/codex/tree/rust-v0.180.0) 的许可、NOTICE、Windows 文件签名和提示中的下载大小。

本机构建时，将签名清单 LayerScene-release.json 放在 ZIP 同目录。构建工具核对预置公钥指纹、签名与文件摘要，调用系统 .NET Framework 64 位编译器，将压缩后的市场 ZIP 嵌入 EXE。请在已安装 Codex 的 Windows x64 机器上，用普通用户权限执行以下步骤。发布验收时，如允许测试实际下载约 165 MiB 的备用 CLI，请先在本次 PowerShell 会话设置 `$env:LAYERSCENE_TEST_CLI_DOWNLOAD = '1'`。

```powershell
$packages = @(Get-ChildItem -LiteralPath $output -Filter 'LayerScene-*-win-x64.zip' -File)
if ($packages.Count -ne 1) { throw '请核对唯一的市场 ZIP' }
node scripts/build-windows-installer.mjs $packages[0].FullName $output
if ($LASTEXITCODE -ne 0) { throw '安装器构建失败' }
$env:LAYERSCENE_TEST_ZIP = $packages[0].FullName
$env:LAYERSCENE_TEST_SETUP = Join-Path $packages[0].DirectoryName ($packages[0].Name.Replace('-win-x64.zip','-Setup-x64.exe'))
node --test test/editor/windows-installer.test.js test/editor/plugin-updates.test.js test/editor/plugin-switch.test.js
if ($LASTEXITCODE -ne 0) { throw '安装与更新测试失败' }
```

安装测试在隔离的 `CODEX_HOME` 中登记市场，验证首次安装、重复运行、来源冲突、文件保护和 55 MiB 体积上限。模拟 Windows 错误 5 时，默认验证取消下载和拒绝残缺包。启用实际下载后，还会模拟再次确认、下载并安装，检查临时文件回收和日志脱敏，再用本机命令复查插件状态。记录是否启用了实际下载，单看通过数无法区分两种范围。


## 核对正式发布附件

正式发布需另行授权。测试草稿和预发布使用独立测试密钥。每个正式版均附带离线查看器。GitHub 工作流会构建、上传并回读查看器。手动发布时，按下方命令在签名包对应的干净提交中生成查看器并核对四个文件的摘要。

```powershell
node --test test/editor/project-viewer.test.js
if ($LASTEXITCODE -ne 0) { throw '查看器测试失败' }
node scripts/viewer/build.mjs
if ($LASTEXITCODE -ne 0) { throw '查看器构建失败' }
$viewer = Join-Path $output 'LayerScene-Viewer.html'
[IO.File]::Copy((Resolve-Path 'dist/viewer/叠境查看器.html').Path, $viewer, $false)
$files = @($env:LAYERSCENE_TEST_SETUP, $env:LAYERSCENE_TEST_ZIP, (Join-Path $output 'LayerScene-release.json'), $viewer)
$sums = foreach ($file in $files) {
    $digest = Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop
    '{0}  {1}' -f $digest.Hash.ToLowerInvariant(), (Split-Path -Leaf $file)
}
$sums | Out-File -LiteralPath (Join-Path $output 'SHA256SUMS.txt') -Encoding ascii -NoClobber
```

在 [GitHub Releases](https://github.com/Warlock0805/LayerScene/releases) 核对正式标签 `v主.次.补丁`、提交与签名清单一致。上传以上四个文件和 `SHA256SUMS.txt`。查看器的附件名固定为 `LayerScene-Viewer.html`，显示名称为「叠境查看器 · 离线查看工程（HTML）」，类型为 `text/html`。在版本说明中附上本版查看器下载链接。从公开链接下载全部附件，逐一比对大小和 SHA-256，并检查仓库首页的[最新查看器](https://github.com/Warlock0805/LayerScene/releases/latest/download/LayerScene-Viewer.html)指向本版。通过独立可信渠道提供版本、EXE 和 ZIP 摘要及公钥指纹。

2026-12-25 重发的 [v0.1.28](https://github.com/Warlock0805/LayerScene/releases/tag/v0.1.28) 对应提交 `2a86f672`。本机构建目录为 `dist/0.1.28-setup/`，安装器为 53,969,920 字节。`dist/0.1.28/` 保留旧版同名附件供恢复。内置更新只接受更高版本。

## 本机验证与切换交接

- 上述更新与切换测试用真实 ZIP 和一次性测试签名验证导入与交接。运行前设置 `$env:npm_lifecycle_event = 'test:browser'` 可同时执行隔离 Edge 用例。更新测试使用模拟的 GitHub 响应。
- 更新模块位于 `src/editor/plugin-updates.js`。编辑器用私有数据目录下的 `updates` 保存 `trusted.sha256` 和独立候选目录。安装器使用构建脚本独立固定的指纹验签，已有指纹不一致时停止。尚未配置时，安装器在验签和来源核对通过后保存该指纹。手动安装 ZIP 时由使用者首次独立核对并保存指纹。更换时由管理员先独立核对并归档旧配置，再配置新指纹。旧指纹签名的候选会失效。
- `createPluginUpdates({directory})` 的 `status()` 返回当前运行版本、指纹和本机候选标识。标识仅供定位。切换前再次调用 `candidate(id)`，用返回的 `release`、`signingKeyId` 及 `files` 中的原始已核验内容完成版本对照和独立目录准备。校验失败时保留现有服务，禁止复用上次校验结果。未配置指纹时不能导入或下载候选。
