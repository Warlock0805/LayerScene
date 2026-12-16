# 04: 批量换风格

**What to build:** 在批量工作台为相关界面选用同一风格，逐页核对变体、弹窗和参考关系，暂停或重开后能从原批次继续。

**Blocked by:** 03 单页换风格

**Status:** ready-for-agent

**Resolution:** completed

[工作流内置与组件识别统一规格](../spec.md) · 用户故事 11、15

- [x] 在无个人 Skill 的隔离环境中，用同一主体、状态变体、弹窗和另一独立界面创建批次，核对各页目标、共用元素及参考依据。
- [x] 只处理勾选范围，真正重复的源图保留对应关系。同一系列按规则排队，独立页面沿用现有并发限制。计划与预览不消耗生图额度。
- [x] 用合成回执覆盖成功、失败和结果未知。工作台逐页显示当前状态和可继续项，部分失败不覆盖其他页的成果。
- [x] 暂停、关闭重开并明确接续后，沿用原版本、原任务、调用记录和剩余额度。已完成页面不重做，未知调用先核对。
- [x] 逐页核对正式稿与原清单，回接不同界面后保持页面归属和用户的采用选择。

## Comments

### 2026-12-16 · 批次工作台、原清单及主聊天调度

实现 `4044f6a0`、`38595913`。Node.js 24.22.2 使用临时工程、空的 `CODEX_HOME` 和独立 HTTP 测试服务（`listen(0)`）。工作台使用随附 `change-ui-style-2026-12-16`，指纹 `55ceaa4d9e11fca38b6db0fd15879ae841051854c928701e93fc5145f20c7656`。执行原清单脚本及验收工具，图片、审核和聊天回执均使用受控样本，真实模型和生图调用为零。

- 仓库插件命令入口核对五个来源和四个制作目标。设置页与相同字节副本共用一项，开启状态变体和确认弹窗分别等待设置底图，活动页独立。预览、重复登记和刷新保留原清单、逐页请求及调用上限。版本不符时拒绝登记。
- 工作台核对单选余图的交接范围。未回接调用显示原 ID 和「核对原调用」，阻止另发聊天请求。已核实的在途调用可沿原协调凭据并行处理独立页。候选或底图未通过时，其他页面的成果仍可读取。正式稿按原调用、组件记录及底图采用版核对，切换界面后返回原页。
- 工程主聊天在整批规划时读取随附规则文件及摘要，规划消耗为零。暂停后重开显示已用一次，明确接续才派发依赖页，保留原版本、原规划请求及底图，已完成页只有一次执行。缺失原版本时给出恢复提示并维持暂停。
- 第 1 项仍待在统一编辑器 `http://127.0.0.1:4325/batch-workbench` 与实际安装插件联调。当前聊天的 `layerscene_single_restyle` 只公开 `start` 和 `sync`，`layerscene_batch_restyle` 缺少 `workflowFingerprint`。更新插件并刷新宿主工具后，通过 `layerscene_batch_workbench` 打开测试批次，核对「样图与批次风格」「整图制作与采用」及 `layerscene_batch_style`、`layerscene_batch_visuals` 的 `read`。整批登记从单页 `workflow` 取得规则及指纹，传入批次 `start`，通过 `sync` 对照总览。

`5bef2264` 的随附资源、插件、工作台、历史回接和开发同步共 64 项通过，主聊天调度 10 项通过。合入历史复核后在 `225c1976` 复验工作台与批次回接，23 项全部通过。

```powershell
node --test --test-concurrency=2 test/editor/batch-workbench-restyle.test.js test/editor/batch-workbench-style.test.js test/editor/canvas-batch-restyle.test.js test/editor/project-style-sample.test.js test/editor/canvas-restyle.test.js test/editor/bundled-workflows.test.js test/editor/workflow-development.test.js
node --test --test-name-pattern='批量换风格先调用' test/editor/current-session.test.js
node --test --test-concurrency=3 test/editor/batch-workbench-restyle.test.js test/editor/batch-workbench-style.test.js test/editor/canvas-batch-restyle.test.js test/editor/project-style-sample.test.js
```

### 2026-12-16 · 综合验收

`b1ee46d9` 在空个人 Skill 目录用隔离安装插件登记批次、同步并打开工作台。在统一编辑器核对 5 个来源、4 个制作目标、系列关系、参考图、样图待确认和整图制作。调用 `batch_style` 和 `batch_visuals` 的 `read`，返回重开后未批准，已用 0 次。见[综合验收 B](../acceptance.md#实机证据)。
