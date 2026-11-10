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
| 06 | [代表界面采用后扩展整批](issues/06-representative-page-batch.md) | 整票阻塞 | 等待画布05整票完成 |
| 07 | [单界面制作与可编辑装配](issues/07-component-production-assembly.md) | completed | 原清单与完整小界面交付证据已复核 |
| 08 | [用整批总额预分配并执行组件制作](issues/08-batch-budget-allocation.md) | completed | 原完成 |
| 09 | [多图调度与局部中断恢复](issues/09-multi-page-scheduling-recovery.md) | 验收复核 | 无，可独立开始 |
| 10 | [单实例修订与明确同步](issues/10-component-version-reuse.md) | 验收复核 | 无，可独立开始 |
| 11 | [在工作区保存风格并使用素材与经验](issues/11-contextual-style-assets.md) | completed | 原完成 |
| 12 | [保存、恢复并交付可编辑工程](issues/12-editable-project-delivery.md) | completed | 原完成 |
| 13 | [核心创作与交付的综合体验](issues/13-integrated-experience-acceptance.md) | 整票阻塞 | 07已完成；等待06、09、10、14、15、16整票完成 |
| 14 | [保留内容的布局调整](issues/14-layout-adjustment.md) | 验收复核 | 无，可独立开始 |
| 15 | [文字创作整体视觉稿](issues/15-text-visual-creation.md) | 验收复核 | 无，可独立开始 |
| 16 | [整图局部细节修改](issues/16-full-image-detail-edit.md) | 验收复核 | 无，可独立开始 |


## 执行与验收

- [固定地址五路线点验](../open-tasks-20261110/canvas-local-browser.md)补足零图片入口、输入审阅、返回与浏览器重开；U05首项已核对，整体仍7 completed、9开放。独立副本没有继承主聊天或执行许可，所有真实图片、质量、采用及同步缺项继续单列。

- [当前采用视图补修](../open-tasks-20261110/candidate-state-review.md)已整合，最终21/21及双轴0/0；0.1.2缓存已同步而最新宿主加载及真实MCP Apps仍待验。原文字请求仅查询、不重新提交，U02继续开放。P12独立副本的真实接入拒绝和原单到期不改变本票原单文字成果。

- 当前共16票：7项completed、9项开放。07本轮复核完成；02、05、09、10、14、15、16可按各票范围推进。06、13仍受整票前置阻塞。
- 05仅覆盖截图换风格；原05中的布局调整、文字创作、整图细节分别由14、15、16承接，四条路线分别验收。
- 06只等待05整票完成。13的07前置已完成，仍等待06、09、10、14、15、16整票完成；11/12复用既有完成，05通过06传递依赖，综合票只补验衔接。
- 02只交付插件最小零图片链，完整同任务比较与插件采用收益全部由[工作流07](../workflow-reliability/issues/07-plugin-entry-comparison.md)验收；13核心综合体验不等待插件。
- 代表稿此前未通过、未采用及未扩展结果保持；首次生成或补缺不能替代单实例修订。不同样本、真实并发和受控结果分别取证。
- [20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)保留发布快照；当前完成范围以各票及[需求映射](requirements-map.md)为准。插件0.1.2真实宿主重载后已读取同一目标；额外批准1次原接入续期已核验保存。唯一文字请求u02-zero-text-20261110-4097515c-01已真实回流，本地明确采用、保存及同地址冷重开通过；实际MCP Apps面板仍未观察，U02保持开放。文字1/1、图片0且图片未授权，见[现场记录](../open-tasks-20261110/zero-text-01.real-chain.md)。
当前跨规格124 completed、3 wontfix、11 open，本轮9票完成；P06时效补修合入3c19afad后按票内口径恢复完成，P12七张整票前置重新成立但自身2/3/6仍开放，见[跨规格状态](../spec-ticket-applicability.md)。插件0.1.2真实宿主重载后已读取同一目标；额外批准1次原接入续期已核验保存。唯一文字请求u02-zero-text-20261110-4097515c-01已真实回流，本地明确采用、保存及同地址冷重开通过；实际MCP Apps面板仍未观察，U02保持开放。文字1/1、图片0且图片未授权，见[现场记录](../open-tasks-20261110/zero-text-01.real-chain.md)。a5dd全套1468与旧84全套1461、插件14、TTL139及合后14分别适用。
