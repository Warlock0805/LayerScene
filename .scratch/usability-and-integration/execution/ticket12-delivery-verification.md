# 可编辑工程交付验证

## 交付范围

- 导出面板可选附上完整工程备份；独立 PNG、整屏预览、通用布局与备份使用同一次核对的工程状态。
- 工程备份包含所有界面、普通文字、图层组、原始图片、历史素材版本及任务来源；重复备份重新打包当前资料，排除历次交付的完整工程包。
- 原工程重开保留工程级界面设计与组件制作聊天；独立恢复副本保留聊天来源，使用独立持续界面身份，不取得原聊天绑定或历史任务的调用许可。
- 已退役工程的旧连接单继续保留原始未知状态。数据目录接入只依据匹配数据根、工程 ID、`retired: true` 和 `state: purged` 的真实回执解除其占用；迟到回写仍被拒绝。

## 自动验证

验证使用独立临时工程与动态端口，未修改产品服务、真实工程和本机私有连接单。

公开 HTTP 与编辑器脚本验证覆盖：联合交付及重新核对、完整备份下载、原工程与副本分别保存和冷重开、双职责聊天来源隔离、组件执行者身份和 `assemblyScope` 保全、历史任务恢复门禁、导出与恢复后返回画布继续编辑、损坏依赖与保存失败恢复。

真实 Edge 无头浏览器验证具有独立预期的透明像素、红蓝图层覆盖、旋转范围、普通文字绿色字形及画布字形宽度；下载的完整备份与图层布局、文字、隐藏层及原始 PNG 字节一致。新工程引导完成并关闭后检查实际画布，避免异步引导遮挡截图。

相关回归文件：

```text
test/editor/editable-delivery.test.js
test/editor/export-panel.test.js
test/editor/export-browser.test.js
test/editor/page-export.test.js
test/editor/page-export-review.test.js
test/editor/portable-project.test.js
test/editor/component-production-workflow.test.js
test/editor/data-location.test.js
test/editor/fresh-project-baseline.test.js
test/editor/project-save-contention.test.js
```

合并集成提交 `0faac6a` 后，在任务分支 `ba39580` 执行上述全部文件：80 项测试通过，失败 0，跳过 0（37.46 秒）。图片工具与外部宿主采用受控边界，未调用真实图片生成。

## 待验范围

固定产品地址 `http://127.0.0.1:4325/` 的最终集成点击链路、真实 Codex 双职责协作、真实制作结果的交付质量和任务 13 的完整验收仍由主代理验证。此记录不表示任务全部适用验收已完成。
