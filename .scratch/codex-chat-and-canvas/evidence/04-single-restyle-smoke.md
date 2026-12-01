# 04 · 单图换风格实测

2026-12-01，在真实 Codex 开发聊天用两张独立的 640 × 360 合成设置页做一次获准的 `image_gen` 验收。设置页和确认的墨绿铜边参考分别作为内容和风格输入，工具使用 [冻结提示词](04-restyle-source/settings-prompt.md)。

- 在原页先冻结 `layerscene_single_restyle` 请求 `09201899-bf15-a9c4-cf0a-a05413f34c1f`。原 `change-ui-style` schema-5 台账登记一次调用 `4cbd72c8d19e4bc29f462ec2cc71941d`。输出 1672 × 941 PNG，四条原文和拨钮方向逐项检查通过。候选原图及 `ai生成/settings.png` 的 SHA-256 均为 `72543ea5890be6392b984582cac45ee2c96918c2bfb4808f3b8a4e2b23d4095f`。
- 由原脚本完成 `return-result`、schema-7 审查、`sync-components` 和正式晋级。`ui_style_job.py check` 通过，正式 PNG、同名 `settings.components.json`、提示词和调用证据都留在隔离素材目录。
- 导入另一页后用它的地址回接同一个请求，候选仍在发起时的设置页。候选先登记为待审，再读取正式记录。真实 Codex 右侧预览显示正式路径，通过「返回画布 → 采用为视觉依据」才成为当前视觉依据。随后组件观察默认选中正式稿，原图选项仍在，公开工具返回所选正式稿版本和同一 SHA-256。
- `layerscene_single_restyle` 由集成插件命令行调用，生图在当前真实聊天完成，查看与采用在 Codex 内置浏览器完成。只交付文件、失败、重复回接和迟到历史由独立 HTTP、MCP 和编辑器回归补充验证。
