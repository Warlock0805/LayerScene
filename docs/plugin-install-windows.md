# 安装与恢复说明

## 首次安装

使用 Windows 10 或 11 x64 及支持本地插件市场和本地 MCP 的 Codex 桌面端。通过团队可信渠道核对正式版本、签名指纹和 ZIP 摘要。请从 [GitHub Releases](https://github.com/Warlock0805/LayerScene/releases) 的同一正式版下载原名 ZIP 和 LayerScene-release.json。先通过独立可信渠道取得团队公布的版本、ZIP 的 SHA-256 和签名公钥指纹。缺少任一项时先联系维护者。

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

## 检查正式版本

首次打开「更多 → 关于叠境」，输入团队独立提供的签名公钥指纹，核对后点「已独立核对，保存指纹」。暂未收到可信指纹时可以继续本地编辑。

点「检查更新」查看当前运行版本、目标版本、兼容范围和变更说明。点「确认下载并验证」才开始下载 ZIP。网络中断、限流或私有仓库无法匿名读取时，可用自己的 GitHub 账号取得同一正式版的两个附件，在「手动选包」按住 Ctrl 同时选中。两种方式都验证签名、版本和包内文件。验证成功后显示已暂存的候选版本，现有工程和服务保持原状。

## 恢复

- **来源已移动或入口失效**　保存所有工程，等在途任务完成。记录现有来源路径与版本，备份原市场目录、`%LOCALAPPDATA%\LayerScene` 和自定义工程目录。优先将原版完整目录恢复到登记位置。更换来源时先核对两版差异，按 Codex 提示切换并重新启用。保留旧目录和启动记录，避免手动覆盖插件缓存。若新版本失败，恢复已核实的原来源，旧版仅打开兼容的数据副本。
- **启动失败或图片依赖缺失**　核对已解压 `layerscene/runtime/node/node.exe`、`layerscene/runtime/python/python.exe`、`PIL` 和 `layerscene/app/src/editor/start.js`，检查系统兼容性和执行权限。缺件时在新目录完整解压可信版本并按上一步恢复。若宿主无法展开 `${PLUGIN_ROOT}`，请更新到支持本地插件启动命令的宿主后重试。
- **4325 被占用**　确认进程与来源，若是旧叠境，先保存所有工程、等待任务结束，再关闭已核实的旧服务。其他程序请联系维护者协调释放端口，保留未知进程。重新从聊天打开画布。
- **停用或重装**　默认工程保存在 `%LOCALAPPDATA%\LayerScene\projects`，设置保存在其上级。保留整个用户数据目录及自定义路径。重装后检查数据位置，需要时在设置里选择包含原工程子目录的既有目录再重启。

## 第三方组件

运行时版本与摘要见 `release.json`。随附 Node.js、CPython 嵌入版、Pillow 及其第三方声明分别见 `layerscene/runtime/node/LICENSE`、`layerscene/runtime/python/LICENSE.txt` 和 `layerscene/runtime/python/pillow-10.3.0.dist-info/LICENSE`。Python 使用随附的模块搜索路径及初始化脚本。仅限按所附条款使用和再分发各组件，含 CPython 许可所列 Microsoft Distributable Code 使用和再分发限制。
