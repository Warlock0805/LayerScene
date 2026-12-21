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
