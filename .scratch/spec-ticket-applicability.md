# 规格与任务适用关系

## 组件状态、颜色派生、人工修订与插件分发

[产品规格](component-states-and-plugin-delivery/spec.md)约定分层与组件观察手势、置灰复用、随资源交付说明、自动派生、人工修订、Windows x64 插件分发、本地反馈及 GitHub 更新。[确认版实施方案](component-states-and-plugin-delivery/implementation-plan.md)提供操作路径、数据示例和验收步骤。已有工程、任务授权、历史工作流与图版交付沿用下列专项约定。

[19 张实施工单](component-states-and-plugin-delivery/issues/)按直接前置关系编号。[验收汇总](component-states-and-plugin-delivery/acceptance.md)列出各项状态、复验记录和实机缺口。

| 优先级 | 工单 |
| --- | --- |
| P0 | [01 分层拖动已有选择](component-states-and-plugin-delivery/issues/01-layer-selection-drag.md) · [02 观察框拖动已有选择](component-states-and-plugin-delivery/issues/02-observation-selection-drag.md) · [03 实例置灰与独立交互](component-states-and-plugin-delivery/issues/03-instance-presentation.md) · [04 单图识别共用彩色底图](component-states-and-plugin-delivery/issues/04-single-image-grayscale.md) · [05 系列与跨页复用状态](component-states-and-plugin-delivery/issues/05-series-state-reuse.md) · [06 选件和单页随资源交付说明](component-states-and-plugin-delivery/issues/06-resource-handoff.md) · [07 批量和正式程序包还原](component-states-and-plugin-delivery/issues/07-batch-program-delivery.md) |
| P1 | [08 已有母版自动派生颜色](component-states-and-plugin-delivery/issues/08-color-variants.md) · [09 改色区域与差异修正](component-states-and-plugin-delivery/issues/09-color-mask-edit.md) · [10 缺母版时自动制作并派生](component-states-and-plugin-delivery/issues/10-automatic-base.md) · [11 手修导回当前实例](component-states-and-plugin-delivery/issues/11-manual-revision.md) · [12 跨页同步与整次撤销](component-states-and-plugin-delivery/issues/12-revision-sync.md) · [13 后续制作标准与手修保护](component-states-and-plugin-delivery/issues/13-preferred-revisions.md) · [14 母版修订联动颜色变体](component-states-and-plugin-delivery/issues/14-derived-revision-sync.md) · [15 多入口混合制作与历史续作](component-states-and-plugin-delivery/issues/15-mixed-workflow.md) |
| P2 | [16 Windows x64 插件首次安装](component-states-and-plugin-delivery/issues/16-windows-plugin.md) · [17 本地问题反馈包](component-states-and-plugin-delivery/issues/17-local-feedback.md) · [18 GitHub 正式版本检查与验包](component-states-and-plugin-delivery/issues/18-github-release-check.md) · [19 安全切换、恢复与聊天复验](component-states-and-plugin-delivery/issues/19-plugin-upgrade-recovery.md) |

## 创作工作流内置与组件识别

[工作流内置与组件识别统一规格](bundled-workflows/spec.md)规定随附规则来源、开发版同步与正式版升级、组件识别、旧进度条复核和分层还原的验收范围。[ADR 0016](../docs/adr/0016-bundled-creative-workflows.md)记录版本管理决策。工程归属及历史验收沿用现行编辑器规格和各专项约定。

## 编辑器重构与图版创作

当前工程入口、版本归属、任务恢复、分层操作与交付以[编辑器重构规格](editor-refactor/spec.md)为准。下列专项规格保留各自的业务约束和历史验收依据。2026-12-14，[36 张工单](editor-refactor/issues)已关闭。[全量回归与实机验收](editor-refactor/issues/36-editor-regression.md)分别记录软件验证、原生图审核、分层复验和正式交付的适用范围。

## 叠境无限画布

[叠境无限画布规格](image-version-canvas/spec.md)规定默认图版画布、节点来源与分支操作，以及按确切版次进行分层编辑、审核、采用和正式交付。工程打开、备份恢复和 Codex 任务接续沿用共用编辑器。[十张实施任务](image-version-canvas/issues)均已关闭，真实 Codex 右侧的默认打开及独立网页对比见[任务 10](image-version-canvas/issues/10-verify-and-enable-default-canvas.md)。

## 工程画布的日常入口与按需操作

[日常入口与按需操作规格](project-canvas-navigation/spec.md)规定 Codex 右侧和独立网页的共用精简布局、具体按钮归属、聊天采用与正式双交付入口及验收。界面数据、批次确认、已有成果回接和交付条件沿用下方的工程画布工作流。[ADR 0014](../docs/adr/0014-project-canvas-entry-and-confirmation.md)记录共用布局与确认边界。[本轮 9 张工单](project-canvas-navigation/issues)均已验收关闭，聊天采用和正式双包的实机证据见[工单 08](project-canvas-navigation/issues/08-adopt-screen-from-chat.md)和[工单 09](project-canvas-navigation/issues/09-deliver-packages-from-chat.md)。

## 工程画布工作流

工程画布工作流的 12 张工单已完成。正式「@叠境」默认打开原工程画布，原界面承接素材接回、整图与组件审核、还原装配、画幅适配和正式双交付。批次工作台可从聊天明确打开。当前入口和操作见[叠境 Codex 插件](../plugins/layerscene/README.md)及[工程画布使用手册](../docs/editor.md#工程画布中的审核返修和交付)。

2026-12-04，使用桃园的 Loading、官职可领取及官职已领取三个已有界面完成实机验收。连续确认只执行一次，两个聊天以及刷新、关闭后重开均可读取同一回执。三份美术工程独立重开编辑，程序包仅用交付文件在独立 Canvas 2D 还原三个界面的三种画幅。验收复用已审核 PNG，新增生图为 0。

工程入口、零生图确认及双交付以[工程画布工作流规格](project-canvas-workflow/spec.md)为准。原逐票验收保存在本机 `.scratch/project-canvas-workflow/issues/`，甲乙零生图回执和桃园三页正式交付的既有记录位于本机 `.scratch/codex-workflow-redesign/acceptance/13-real-batch/`。工单关闭规则见[本地任务跟踪](../docs/agents/issue-tracker.md)。

## 2026-11-10 历史适用关系

订阅协作 11 张工单及当时统计见[新旧任务状态总览](subscription-workflow-plan/task-status.md)。下文保留原 138 票适用关系与当时的核对范围。

核对日期：2026-11-10。需求依据为已确认的[工程主聊天规格](unified-project-coordination/spec.md)、[方案确认](unified-project-coordination/design-review.md)及[ADR-0008](../docs/adr/0008-current-chat-coordination.md)。本索引只组织跨规格关系，不另行定义产品行为。

上一轮索引整理的任务计数、历史评论保护及本地链接结果见[原验证记录](spec-ticket-applicability-check.json)。20项方案已经用户确认并发布，见[发布方案](spec-ticket-revision/review-plan.md)与[发布核验](spec-ticket-revision/publication-validation.json)。[定义核验](spec-ticket-revision/verification.json)保留发布前状态。原范围共138张票，126张completed、3张wontfix、9张开放；发布时115/3/20保留为历史快照。

### 当前使用规则

- 每个工程使用一个主聊天，界面设计与组件制作是内部业务职责；新任务不再要求每个界面建立长期编辑聊天。
- 当前聊天接入、编辑器准备主聊天并开始、选择已有主聊天及明确接续，以工程主聊天规格为准。被动打开、仅核验身份或恢复连接不授予新的业务及图片许可。
- 原手动预填及分职责聊天保留兼容和历史查询边界。它们不再作为新主流程的开发前置，也不因新入口通过而取得旧流程已验收的结论。
- 身份核验、跨工程隔离、原请求唯一性、未知结果核对、预算保护、暂停和方向替换、独立副本执行权隔离继续有效。
- 组件制作、装配和多图调度复用已合入实现。已有受控、真实宿主、浏览器和图片证据按具体条件映射；不同来源、版本、创作起点或并发条件不得互相冒充。

### 本轮任务的当前处置

“验收复核”表示已有实现记录，需要核对当前适用范围及证据；不保证所有原条件已满足。发现具体行为缺口后才安排对应修复。“被替代”采用现有 `wontfix` 标签，不填写 `Resolution: completed`。

| 规格 | 编号 | 当前工作 | 保留范围或承接依据 |
| --- | --- | --- | --- |
| [用户连接与绑定](portable-codex-connection/ticket-plan.md) | [01](portable-codex-connection/issues/01-client-interface-feasibility.md) | 被替代 | 默认手动预填绑定由主聊天01/02承接；旧手动路径保留兼容事实，不继续作为默认入口开发。 |
| 同上 | [02](portable-codex-connection/issues/02-local-client-connection-projects.md) | completed | 客户端定位、版本、兼容设置仍有效；使用当前接入验证设置作用。 |
| 同上 | [03](portable-codex-connection/issues/03-submission-preflight-routing.md) | 被替代 | 每界面长期编辑聊天及其准备路由由主聊天01/02/04承接；内部双职责和旧请求保护保持。 |
| 同上 | [04](portable-codex-connection/issues/04-management-timeout-reconciliation.md) | completed | 有限等待、原操作核对和保存失败恢复；复用主聊天02/05，不重建状态机。 |
| 同上 | [05](portable-codex-connection/issues/05-change-engine-codex-project.md) | completed | 更换Codex项目仍需独立核对；更换主聊天证据不能代替项目迁移。 |
| 同上 | [06](portable-codex-connection/issues/06-work-chat-availability-continuation.md) | completed | 主聊天可用性、明确接续及旧请求归属；同工程同一真实聊天允许承接两个职责。 |
| 同上 | [07](portable-codex-connection/issues/07-persistent-pending-drafts.md) | completed | 草稿持久化、明确提交、跨标签去重及未知原请求保护。 |
| 同上 | [09](portable-codex-connection/issues/09-scoped-artifacts-access.md) | completed | 跨工作目录及项目的规则、素材和宿主访问证明，不能用同目录可读代替。 |
| 同上 | [12](portable-codex-connection/issues/12-independent-use-validation-docs.md) | 复核交付，保持开放 | 沿现有映射串联设置、主聊天、草稿及项目更换的一条完整链，只补验联动差项。 |
| 同上 | [13](portable-codex-connection/issues/13-project-binding-onboarding.md) | completed | 复用现有引导、稍后本地编辑、主聊天准备与独立副本保护。 |
| 同上 | [14](portable-codex-connection/issues/14-batch-chat-readiness.md) | 被替代 | 逐界面聊天创建/关联总览不再开发；业务成员、预算、部分失败和明确范围由主聊天08承接。 |
| [画布工作流](usability-and-integration/ticket-plan.md) | [02](usability-and-integration/issues/02-codex-entry-probe.md) | completed | 单文字目标的真实面板、身份、提交、状态及零图片回流；完整插件比较归工作流07。 |
| 同上 | [05](usability-and-integration/issues/05-canvas-natural-language-creation.md) | 验收复核 | 截图换风格及保留项单独验收；布局、文字创作和整图细节分别移交14–16。 |
| 同上 | [06](usability-and-integration/issues/06-representative-page-batch.md) | 整票阻塞 | 等待画布05整票完成；代表界面采用后扩展其余界面，此前未采用的代表稿不重判合格。 |
| 同上 | [07](usability-and-integration/issues/07-component-production-assembly.md) | completed | 复用主聊天03/04/07及奖励交付06，逐项核对原清单和整屏要求，不重开发制作装配。 |
| 同上 | [09](usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 验收复核 | 复用主聊天05/08/09；区分跨图工作流重叠与原生图片工具同时执行。 |
| 同上 | [10](usability-and-integration/issues/10-component-version-reuse.md) | completed | 真实单实例候选、采用、恢复、明确跨页同步及进程冷重开通过。 |
| 同上 | [13](usability-and-integration/issues/13-integrated-experience-acceptance.md) | 整票阻塞 | 核心流程改用工程主聊天；07、10已完成，仍等待06、09、14、15、16。代表批次、各创作起点及局部同步分别验收；插件采用由工作流07独立验收。 |
| 同上 | [14](usability-and-integration/issues/14-layout-adjustment.md) | 验收复核 | 保留内容的布局调整，承接原05对应起点，独立核对真实流程和质量。 |
| 同上 | [15](usability-and-integration/issues/15-text-visual-creation.md) | 验收复核 | 文字创作整体视觉稿，承接原05对应起点，独立核对真实流程和质量。 |
| 同上 | [16](usability-and-integration/issues/16-full-image-detail-edit.md) | 验收复核 | 整图局部细节修改，承接原05对应起点，独立核对真实流程和质量。 |
| [批次与界面收尾](workflow-reliability/ticket-plan.md) | [07](workflow-reliability/issues/07-plugin-entry-comparison.md) | 独立插件比较 | 画布02已完成，承接完整同任务比较、插件采用收益及对应最终文档；能力不足仍保留未验。 |
| 同上 | [08](workflow-reliability/issues/08-implementation-acceptance-docs.md) | completed | 独立交付当前核心流程及分类证据文档；准确记录插件待比较，不等待07最终采用结论。 |

### 执行顺序与统计

1. 先核对主聊天与奖励交付的既有证据及旧票的实际差项，复用已有实现；需要新现场操作时另行确定具体范围，不继承旧样本调用许可。
2. 客户端设置、项目更换、聊天可用性、资料访问、草稿及引导可以分别复核；代表批次和单实例同步按各自业务前置推进。
3. 当前流程的文档同步不等待插件能力调查；插件同任务比较有其独立前置和验收，未完成时保持开放。
4. 只有确认的行为缺口才进入补开发，不把旧标签、缺少完成标记或已失败的历史样本直接当作待实现功能。

原8份规格共138张票：126张`completed`、3张`wontfix`（被替代）、9张开放。本轮完成11票为连接02、04、05、06、07、09、13，画布02、07、10及工作流08。P06到期预检及原操作续期补修已合入3c19afad，按票内受控元数据和外部返回口径结合固定地址反馈复验恢复完成；此前短暂回到复验为历史节点。发布115/3/20及16项可独立开始保留为发布快照。

连接12独立复核已合入21a59e45，第1/4/5项核对、第2/3/6项开放；当前七张整票前置重新成立，P12本身仍开放，不重新启动或改写其历史证据。当前开放9票为连接12；画布05、06、09、13、14、15、16；工作流07。画布06等待05，画布13等待06、09、14、15、16（07、10已完成），工作流07等待真实完整插件同任务对照。

逐票状态以[验收索引](open-tasks-20261110/acceptance-status.md)为准。固定地址为 http://127.0.0.1:4325/。独立副本已通过原绑定续期。P12原文字提交仍待核对，U02原候选已回流、采用并保存，真实插件面板已完成单次提交、回流和返回。五个图片样本已批准，实际调用和平台审批状态见[图片现场](open-tasks-20261110/image-validation-live.md)。a5dd固定源码完整回归1468/1468通过，后续改动按[验证汇总](open-tasks-20261110/verification.md)分别记录。

后续现场已补足P12清洁设置至主聊天接入与返回、实际项目更换、候选双职责和同草稿重审，仍待原诊断执行和同草稿唯一提交。U02真实宿主已显示内嵌面板且同原请求返回当前候选已采用；深浅色补修已合入，实际面板操作仍保留开放。见[最新逐票状态](open-tasks-20261110/acceptance-status.md)与[当前产品运行记录](open-tasks-20261110/current-run.md)。

基础功能44项、工作区统一21项、工作流对齐23项、工程主聊天10项、奖励透明续作2项的既有完成记录保持。旧验收中的历史失败、未勾条件和具体样本均保留，不由本索引改写。

### 核对边界

| 事实面 | 本轮状态 |
| --- | --- |
| 代码 | 本次索引同步不修改源码；当前3c19afad及原修复证据沿各票定位。 |
| 运行态 | 引用已有实际浏览器、宿主及授权记录；本次文档同步不执行产品操作，a5dd完整回归已结束，后续修复与真实宿主分别列证。 |
| 文档 | changed-and-verified：核对任务编号、标签、依赖、完成标记、历史评论和本地链接。 |
| 规则 | verified-current：沿本地任务规则与已确认需求；未修改工作规则、hooks或领域决策。 |
| 记忆 | out-of-scope：没有授权写入记忆。 |
| 工作区 | verified-current：保留原有修改、工作树、工程、素材和证据，不清理或移动。 |
