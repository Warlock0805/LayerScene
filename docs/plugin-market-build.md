# 构建 Windows x64 叠境插件市场包

在待验提交的干净 Windows x64 工作树根目录执行。构建机需要 Git、Node.js 24 和 Windows 随附的 tar。将以下三个上游原始文件放在同一输入目录。构建程序离线核对文件名、锁定的 SHA-256、插件入口和工作流指纹，随包保留对应原版许可。

- [node-v24.22.2-win-x64.zip](https://nodejs.org/dist/v24.22.2/node-v24.22.2-win-x64.zip)，[官方摘要](https://nodejs.org/dist/v24.22.2/SHASUMS256.txt)
- [python-3.11.9-embed-amd64.zip](https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip)，[发行说明](https://www.python.org/downloads/release/python-3119/)
- [pillow-10.3.0-cp311-cp311-win_amd64.whl](https://files.pythonhosted.org/packages/0a/16/c83877524c47976f16703d2e05c363244bc1e60ab439e078b3cd046d07db/pillow-10.3.0-cp311-cp311-win_amd64.whl)，[PyPI 文件列表](https://pypi.org/project/pillow/10.3.0/#files)

```powershell
$env:LAYERSCENE_WINDOWS_INPUTS = Read-Host '原始依赖目录'
$output = Read-Host '新的输出目录'
node --test test/editor/plugin-upgrade.test.js test/editor/plugin-market-package.test.js
if ($LASTEXITCODE -eq 0) { node scripts/build-plugin-market.mjs $env:LAYERSCENE_WINDOWS_INPUTS $output }
```

保留命令输出中的提交、附件名、大小、SHA-256 和文件数。输出目录中存在同名 ZIP 时改用新目录。包内 `release.json` 记录除自身外所有文件。独立签名清单应覆盖完整 ZIP。外部分发前核对第三方许可与再分发条款，并在独立 Windows x64 环境按随包说明实装，核实宿主展开 MCP 命令、当前聊天工具、固定 4325 服务和停用重装。构建与隔离测试不会注册市场或发布附件。

## 制作单文件安装器

安装器嵌入[许可声明](../scripts/codex-cli-notices.txt)。只有本机命令不可用且用户同意时，才下载 [Codex CLI 0.180.0 Windows x64 原始归档](https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-win32-x64.tgz)。升级依赖时更新 `scripts/windows-installer.cs` 中的版本、归档大小、SHA-512 和程序 SHA-256，核对 [OpenAI Codex](https://github.com/openai/codex/tree/rust-v0.180.0) 的许可、NOTICE、Windows 文件签名和提示中的下载大小。

在 Windows x64 上，用上一步生成的唯一市场 ZIP 构建单文件 EXE。构建工具会核对市场清单与文件摘要，调用系统 .NET Framework 64 位编译器并嵌入压缩后的完整市场包。请保留原 ZIP 用于正式签名。安装器没有 Windows 代码签名，需单独核对 EXE 的 SHA-256。

```powershell
$packages = @(Get-ChildItem -LiteralPath $output -Filter 'LayerScene-*-win-x64.zip' -File)
if ($packages.Count -ne 1) { throw '请核对唯一的市场 ZIP' }
node scripts/build-windows-installer.mjs $packages[0].FullName $output
if ($LASTEXITCODE -ne 0) { throw '安装器构建失败' }
$env:LAYERSCENE_TEST_SETUP = Join-Path $output ($packages[0].Name.Replace('-win-x64.zip','-Setup-x64.exe'))
node --test test/editor/windows-installer.test.js
```

实装测试要求本机已有支持本地插件的 Codex。请用普通用户权限运行，测试仅在新建的临时用户目录调用插件管理命令，验证首次安装、重复运行、来源冲突以及文件保护。另一个用例令首选入口触发 Windows 错误 5，清空 PATH 中的备用入口，检查取消下载和拦截残缺包。发布验收时，在运行测试前设置 `$env:LAYERSCENE_TEST_CLI_DOWNLOAD = '1'`，允许测试在模拟用户确认后实际下载约 165 MiB，检查备用命令完成安装、临时文件回收和日志脱敏，再用本机命令独立核对安装状态。

向用户提供核对过的 EXE，另行告知 SHA-256。用户双击并选择「安装到 Codex」。市场目录保存在 `%LOCALAPPDATA%\LayerScene\markets` 下，安装后可删除收到的 EXE。首次安装中断时，保留已准备的目录并重试。同名来源冲突时保留原安装，升级沿用正式版签名流程。安装完成后在 Codex 新聊天中选择「@叠境」并发送「打开画布」。若插件未出现，保存工作后重启 Codex。

## 准备正式签名清单

仅限已获授权的维护者在受控签名机上操作。先确认 ZIP 来自审核过的干净提交，产品版本、提交和摘要与构建记录一致。需要独立保管的 Ed25519 私钥和通过可信渠道预先分发的公钥指纹。指纹使用公钥 DER 编码的 SPKI 字节的 SHA-256，写成 64 位十六进制。签名工具通过标准输入接收 PEM 格式的私钥，不从 Git、GitHub 或用户配置中取密钥。

在已配置 Windows DPAPI 密钥的签名机上，用原 Windows 用户运行以下命令。脚本读取 `%USERPROFILE%\.layerscene-signing\Warlock0805-LayerScene.ed25519.dpapi`，核对公钥指纹，通过标准输入向签名程序提供密钥。请在更换账号、迁移设备或重装系统前按团队密钥管理流程安全备份和测试恢复。仅复制 DPAPI 文件到其他机器无法保证恢复。

```powershell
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

该命令先检查市场包，再签署 UTF-8 编码的 `payload` 字符串原文，输出仅含公钥、签名和正文的外部清单。核对输出的 `signingKeyId`、`tag`、`commit` 和 `assets`。正式发布需另行授权。在 [Warlock0805/LayerScene](https://github.com/Warlock0805/LayerScene/releases) 使用与清单一致的提交和标签 `v主.次.补丁`，保留两个原名附件，并通过独立可信渠道向同事提供版本、ZIP 摘要与公钥指纹。草稿和预发布使用独立测试密钥，不得使用正式签名。

## 本机验证与切换交接

- 运行 `node --test test/editor/plugin-updates.test.js`。可设置 `LAYERSCENE_TEST_ZIP` 为真实市场 ZIP 的绝对路径，检查一次性测试签名、导入与复验。将 `npm_lifecycle_event` 设为 `test:browser` 可同时运行隔离 Edge 用例。用例以模拟发布响应替代 GitHub 联网，仅在临时目录保存测试包。
- 更新模块位于 `src/editor/plugin-updates.js`。编辑器用私有数据目录下的 `updates` 保存 `trusted.sha256` 和独立候选目录。受信任指纹由使用者首次确认后写入，更换时由管理员先独立核对并归档旧配置，再配置新指纹。旧指纹签名的候选会失效。
- `createPluginUpdates({directory})` 的 `status()` 返回当前运行版本、指纹和本机候选标识。标识仅供定位。切换前再次调用 `candidate(id)`，用返回的 `release`、`signingKeyId` 及 `files` 中的原始已核验内容完成版本对照和独立目录准备。校验失败时保留现有服务，禁止复用上次校验结果。未配置指纹时不能导入或下载候选。
