# 安装与恢复说明

## 首次安装

### 单文件安装器

在 Windows 10 或 11 x64 上先安装支持本地插件和本地 MCP 的 Codex 桌面版。进入 [GitHub Releases](https://github.com/Warlock0805/LayerScene/releases/latest)，下载以 `-Setup-x64.exe` 结尾的文件。安装器没有 Windows 代码签名，请遵守设备的应用安装策略。在下载目录打开 PowerShell，将输出与维护者通过独立渠道提供的 SHA-256 核对。

```powershell
$setup = Read-Host '输入下载的安装器文件名'
(Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash
```

用平时运行 Codex 的 Windows 账号双击安装器，点击「安装到 Codex」，无需管理员权限。安装器优先使用桌面版和 PATH 中的本机命令。成功后保留 `%LOCALAPPDATA%\LayerScene\markets` 目录，可删除收到的 EXE。若已有其他来源，请保留原安装并按下文检查正式版本。

如果本机命令缺失或都无法启动，安装器会询问是否下载备用 Codex CLI。选择「取消」会停止安装，重试时可重新选择。点击「下载并继续」后，安装器从 `registry.npmjs.org` 下载 OpenAI Codex CLI 0.180.0（约 165 MiB），校验下载包，用系统自带的 `tar.exe` 解压并校验程序，再自动完成安装。备用命令仅用于本地插件管理。结束后移除下载包和临时程序，保留 `%LOCALAPPDATA%\LayerScene\installer` 下的许可声明。

若安装未完成，请点击「查看安装日志」，将失败步骤和错误码提供给维护者。日志文件名为 `LayerScene-install-*.log`，优先保存在 `%TEMP%`，无法写入时尝试 `%LOCALAPPDATA%\LayerScene\logs`。日志仅保存在本机。若设备策略禁止执行或登记本地插件，请联系设备管理员。

### 手动安装市场包

使用上述 Windows 和 Codex 环境。从 [GitHub Releases](https://github.com/Warlock0805/LayerScene/releases) 的同一正式版下载以 `-win-x64.zip` 结尾的市场包和 `LayerScene-release.json`，保留原名。通过独立可信渠道向维护者取得版本、ZIP 的 SHA-256 和签名公钥指纹。

在下载目录打开 PowerShell，核对以下两行输出是否分别与团队提供的 ZIP 摘要和 64 位公钥指纹一致。签名指纹取自公钥 DER SPKI 的 SHA-256。只在两项都一致且版本正确时继续。下载页与附件中的自报指纹不能代替团队确认。

```powershell
$zip = Read-Host '输入官网下载的完整 ZIP 文件名'
(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
$key = (Get-Content -LiteralPath .\LayerScene-release.json -Raw -Encoding UTF8 | ConvertFrom-Json).publicKey
$hash = [System.Security.Cryptography.SHA256]::Create()
try { [BitConverter]::ToString($hash.ComputeHash([Convert]::FromBase64String($key))).Replace('-', '') }
finally { $hash.Dispose() }
```

完整解压到长期保留的短路径，保留隐藏的 `.agents` 等目录。工程、备份和更新使用独立位置。

在包含 `release.json` 的解压目录打开 PowerShell。先在 Codex 的插件管理中查看已有来源。若已存在 `layerscene-local`，请按下文核对来源，避免重复注册。首次安装使用当前账号的 Codex CLI 依次执行

```powershell
codex plugin marketplace add . --json
codex plugin add layerscene@layerscene-local --json
```

在 Codex 中确认「叠境」已启用。若终端找不到 codex，请从支持本地市场的 Codex 管理入口添加该目录或联系管理员核对 CLI。无需克隆仓库、安装个人 Skill 或导入他人的账号配置。

## 分别检查三项状态

- **本机安装**　在插件管理中确认来源路径及版本和 `release.json` 一致。保留该市场目录。
- **聊天工具**　在新聊天选择「@叠境」，发送「打开画布」。缺少工具或字段时重新打开聊天，必要时重启 Codex。插件安装成功仅说明本机已安装。
- **编辑器**　画布和 [网页编辑器](http://127.0.0.1:4325/) 共用一个本机服务。「更多」中检查图片与组件依赖、工作流版本及能力。导入样例，编辑、保存、重开后导出，确认可读。已就绪的本地编辑和导出可离线使用。订阅、聊天和生成需要使用者自己的 Codex 账号、权限及相应网络连接。

## 从聊天更新

从 0.1.30 起，在已安装的 Windows x64 正式版中发送「检查 @叠境 更新」可查看目标版本、说明和包大小。发送「帮我更新 @叠境」后，按需确认下载与切换。首次使用可直接从聊天开始，无需创建工程。旧版首次升级请在「更多 → 关于叠境」在线检查或手动选包，再重开聊天。

出现草稿、未响应窗口、在途任务或空间不足时，先按提示处理，再要求继续已下载的版本。签名指纹不符时保留原指纹，联系维护者核对。签名无效时请重新获取同一正式版的完整附件。

受理后保留操作编号。Windows 会释放发起切换的旧版插件连接，以便在启动失败时恢复缓存。重连后或编辑器离线时发送「查询 @叠境 更新进度」并提供编号，省略编号可查看最近一次。查到本机已更新后，在新聊天按下方说明复验工具。遇到文件占用时先保存工作，再重启 Codex 并查询原操作。

## 检查正式版本

更新只接受更高的正式版本。已成功安装 0.1.28 的用户无需重装。若此前安装失败，请从 [0.1.28 发布页](https://github.com/Warlock0805/LayerScene/releases/tag/v0.1.28) 重新下载约 51.47 MiB 的 EXE。

Ed25519 更新签名覆盖完整市场 ZIP。首次打开「更多 → 关于叠境」，输入维护者独立提供的签名公钥指纹，核对后点「已独立核对，保存指纹」。暂未收到可信指纹时可以继续本地编辑。

点「检查更新」查看当前运行版本、目标版本、兼容范围和变更说明。点「确认下载并验证」才开始下载 ZIP。在线检查或下载受限时，在「手动选包」按住 Ctrl 同时选中同一正式版的 `-win-x64.zip` 和 `LayerScene-release.json`。两种方式都验证签名、版本和包内文件。验证成功后显示已暂存的候选版本，现有工程和服务保持原状。

### 确认切换与复验

在正式版画布的「关于叠境」中选择暂存版本。先处理各窗口的字段、分层和批次草稿，关闭批次工作台并核对任务中心。确认磁盘有足够空间保存市场、插件和整个工程目录的独立备份后，点「确认保存并切换」。若暂缓，按提示核对原任务或修订冲突，返回这里选用已下载的版本。

切换通过 Codex CLI 登记本地市场。需要可用的 `codex` 命令及该账号的安装权限。若 Codex 提示确认，请核对来源与版本后启用。等同一地址恢复，查看本机安装、编辑器和聊天结果。打开新聊天，展开「复验当前聊天」，将核对请求复制到该聊天，再粘贴返回的 JSON。字段缺失时可重启 Codex 后复查。保留原任务和预算，无需再次安装或重新提交任务。

## 恢复

- **切换中断**　核对 `%LOCALAPPDATA%\LayerScene\updates` 下的 `switch.json`。备份目录包含 `plan.json`、旧插件、工程快照和原有配置。若有 `active.json`，请先确认更新进程是否仍在运行。进程停止后，通过正式画布入口重新打开。启动时会核对原安装和备份阶段，或已完成复验的新版记录。市场切换途中、安装状态不明或恢复受阻时，保留现场并联系维护者核对来源、版本、备份和兼容副本。
- **已恢复兼容副本**　旧版读取独立的本地布局和素材副本。完整历史、外部素材和原任务仍在原位置。先另存副本中的新编辑。恢复到可读取原数据的可信版本、确认市场来源并关闭兼容副本服务后，由维护者将 `updates/recovery.json` 移入本次备份目录，核对原数据配置和启动记录，再重开画布检查原工程。
- **恢复失败**　保留工程原件、所有副本和回执。按 `plan.json` 的 `previous` 核对原来源，与 `layerscene` 备份比对后在 Codex 重新登记并启用。记录未核实时保留现有来源和恢复保护。

- **来源已移动或入口失效**　保存所有工程，等在途任务完成。记录现有来源路径与版本，备份原市场目录、`%LOCALAPPDATA%\LayerScene` 和自定义工程目录。优先将原版完整目录恢复到登记位置。更换来源时先核对两版差异，按 Codex 提示切换并重新启用。保留旧目录和启动记录，避免手动覆盖插件缓存。若新版本失败，恢复已核实的原来源，旧版仅打开兼容的数据副本。
- **启动失败或图片依赖缺失**　核对已解压 `layerscene/runtime/node/node.exe`、`layerscene/runtime/python/python.exe`、`PIL` 和 `layerscene/app/src/editor/start.js`，检查系统兼容性和执行权限。缺件时在新目录完整解压可信版本并按上一步恢复。若宿主无法展开 `${PLUGIN_ROOT}`，请更新到支持本地插件启动命令的宿主后重试。
- **4325 被占用**　确认进程与来源，若是旧叠境，先保存所有工程、等待任务结束，再关闭已核实的旧服务。其他程序请联系维护者协调释放端口，保留未知进程。重新从聊天打开画布。
- **停用或重装**　默认工程保存在 `%LOCALAPPDATA%\LayerScene\projects`，设置保存在其上级。保留整个用户数据目录及自定义路径。重装后检查数据位置，需要时在设置里选择包含原工程子目录的既有目录再重启。

## 第三方组件

运行时版本与摘要见 `release.json`。随附 Node.js、CPython 嵌入版、Pillow 及其第三方声明分别见 `layerscene/runtime/node/LICENSE`、`layerscene/runtime/python/LICENSE.txt` 和 `layerscene/runtime/python/pillow-10.3.0.dist-info/LICENSE`。Python 使用随附的模块搜索路径及初始化脚本。仅限按所附条款使用和再分发各组件，含 CPython 许可所列 Microsoft Distributable Code 使用和再分发限制。
