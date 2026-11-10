# LayerScene 画布工作流任务索引

Status: ready-for-agent

关联[规格](spec.md)、[工程主聊天方案](../unified-project-coordination/spec.md)及[跨规格适用关系](../spec-ticket-applicability.md)。编号与原完成记录保持；一个工程主聊天承接内部设计和制作职责，两个工作区及各创作起点继续有效。

## 当前任务集合

| 编号 | 任务 | 当前工作 | 前置与承接 |
| --- | --- | --- | --- |
| 01 | [建立新工程运行基线](issues/01-fresh-project-baseline.md) | completed | 原完成 |
| 02 | [插件最小零图片回流](issues/02-codex-entry-probe.md) | 独立插件调查 | 无，可独立开始 |
| 03 | [首次准备界面设计聊天并开始任务](issues/03-design-conversation-start.md) | completed | 01（已完成） |
| 04 | [组件聊天接收图片并形成可修订清单](issues/04-component-analysis-workflow.md) | completed | 03（已完成） |
| 05 | [截图换风格与保留项](issues/05-canvas-natural-language-creation.md) | 验收复核 | 无，可独立开始 |
| 06 | [代表界面采用后扩展整批](issues/06-representative-page-batch.md) | 验收复核 | 画布05整票完成 |
| 07 | [单界面制作与可编辑装配](issues/07-component-production-assembly.md) | 验收复核 | 无，可独立开始 |
| 08 | [用整批总额预分配并执行组件制作](issues/08-batch-budget-allocation.md) | completed | 原完成 |
| 09 | [多图调度与局部中断恢复](issues/09-multi-page-scheduling-recovery.md) | 验收复核 | 无，可独立开始 |
| 10 | [单实例修订与明确同步](issues/10-component-version-reuse.md) | 验收复核 | 无，可独立开始 |
| 11 | [在工作区保存风格并使用素材与经验](issues/11-contextual-style-assets.md) | completed | 原完成 |
| 12 | [保存、恢复并交付可编辑工程](issues/12-editable-project-delivery.md) | completed | 原完成 |
| 13 | [核心创作与交付的综合体验](issues/13-integrated-experience-acceptance.md) | 综合体验范围同步与验收 | 画布06、画布07、画布09、画布10、画布14、画布15、画布16整票完成 |
| 14 | [保留内容的布局调整](issues/14-layout-adjustment.md) | 验收复核 | 无，可独立开始 |
| 15 | [文字创作整体视觉稿](issues/15-text-visual-creation.md) | 验收复核 | 无，可独立开始 |
| 16 | [整图局部细节修改](issues/16-full-image-detail-edit.md) | 验收复核 | 无，可独立开始 |


## 执行与验收

- 当前共16票：6项沿原完成，10项开放。02、05、07、09、10、14、15、16可独立开始，共8项。
- 05仅覆盖截图换风格；原05中的布局调整、文字创作、整图细节分别由14、15、16承接，四条路线分别验收。
- 06只等待05整票完成。13等待06、07、09、10、14、15、16整票完成，11/12复用既有完成，05通过06传递依赖；综合票只补验衔接。
- 02只交付插件最小零图片链，完整同任务比较与插件采用收益全部由[工作流07](../workflow-reliability/issues/07-plugin-entry-comparison.md)验收；13核心综合体验不等待插件。
- 代表稿此前未通过、未采用及未扩展结果保持；首次生成或补缺不能替代单实例修订。不同样本、真实并发和受控结果分别取证。
- 发布依据为[20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)。本次仅发布规格和任务修订，不启动开发、聊天、服务操作或图片调用；后续先复用既有实现和证据，确有行为缺口才补修。
