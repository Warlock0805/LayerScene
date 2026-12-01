# 02 · Codex 聊天附件原件实测

2026-12-01，在 Codex 桌面无项目聊天 `01a2303a-dcb0-74c1-89a1-77746a879e18` 中用「添加文件等内容 → 文件和文件夹」附加 [样本清单](02-single-source/fixture.json) 的 28 × 17 PNG。正文只请求核对当前附件，原文件路径由宿主注入。

回合 `01a23062-0eda-7a93-860b-f7ed1d3fc6bb` 的 `userMessage.content` 同时包含带 `Image attachment: true` 的文件说明和 `localImage.path`。该聊天对宿主提供的路径直接读取了 95 字节，SHA-256 为 `fe911aadca1c4e867f57b5235021a148fbfdac85853855634d9d7b0e4a85d756`。

用该路径运行集成版插件的实际 `layerscene_single_image` 命令。`save-attachment` 把原件保存到指定验收素材目录，返回 `projectId: null`，保存文件也是 95 字节且 SHA-256 一致。随后从空画布以 `sourceKind: attachment` 调用 `import`，得到 28 × 17 的可编辑页面。导入记录的尺寸、字节数、SHA-256 及本机素材路径一致，`layerscene_canvas_context` 返回了该页面和所选素材目录。该次桌面回合验证宿主原件输入，后续叠境调用由插件命令行完成。
