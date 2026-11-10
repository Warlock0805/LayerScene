# 规格与任务适用关系

核对日期：2026-11-10。需求依据为已确认的[工程主聊天规格](unified-project-coordination/spec.md)、[方案确认](unified-project-coordination/design-review.md)及[ADR-0008](../docs/adr/0008-current-chat-coordination.md)。本索引只组织跨规格关系，不另行定义产品行为。

上一轮索引整理的任务计数、历史评论保护及本地链接结果见[原验证记录](spec-ticket-applicability-check.json)。20项方案已经用户确认并发布，见[发布方案](spec-ticket-revision/review-plan.md)与[发布核验](spec-ticket-revision/publication-validation.json)。[定义核验](spec-ticket-revision/verification.json)保留发布前状态。当前工作区（`86c5c90b`记录后）：共138张票，123张completed、3张wontfix、12张开放；发布时115/3/20保留为历史快照。

## 当前使用规则

- 每个工程使用一个主聊天，界面设计与组件制作是内部业务职责；新任务不再要求每个界面建立长期编辑聊天。
- 当前聊天接入、编辑器准备主聊天并开始、选择已有主聊天及明确接续，以工程主聊天规格为准。被动打开、仅核验身份或恢复连接不授予新的业务及图片许可。
- 原手动预填及分职责聊天保留兼容和历史查询边界。它们不再作为新主流程的开发前置，也不因新入口通过而取得旧流程已验收的结论。
- 身份核验、跨工程隔离、原请求唯一性、未知结果核对、预算保护、暂停和方向替换、独立副本执行权隔离继续有效。
- 组件制作、装配和多图调度复用已合入实现。已有受控、真实宿主、浏览器和图片证据按具体条件映射；不同来源、版本、创作起点或并发条件不得互相冒充。

## 本轮任务的当前处置

“验收复核”表示已有实现记录，需要核对当前适用范围及证据；不保证所有原条件已满足。发现具体行为缺口后才安排对应修复。“被替代”采用现有 `wontfix` 标签，不填写 `Resolution: completed`。

| 规格 | 编号 | 当前工作 | 保留范围或承接依据 |
| --- | --- | --- | --- |
| [用户连接与绑定](portable-codex-connection/ticket-plan.md) | [01](portable-codex-connection/issues/01-client-interface-feasibility.md) | 被替代 | 默认手动预填绑定由主聊天01/02承接；旧手动路径保留兼容事实，不继续作为默认入口开发。 |
| 同上 | [02](portable-codex-connection/issues/02-local-client-connection-projects.md) | completed | 客户端定位、版本、兼容设置仍有效；使用当前接入验证设置作用。 |
| 同上 | [03](portable-codex-connection/issues/03-submission-preflight-routing.md) | 被替代 | 每界面长期编辑聊天及其准备路由由主聊天01/02/04承接；内部双职责和旧请求保护保持。 |
| 同上 | [04](portable-codex-connection/issues/04-management-timeout-reconciliation.md) | completed | 有限等待、原操作核对和保存失败恢复；复用主聊天02/05，不重建状态机。 |
| 同上 | [05](portable-codex-connection/issues/05-change-engine-codex-project.md) | completed | 更换Codex项目仍需独立核对；更换主聊天证据不能代替项目迁移。 |
| 同上 | [06](portable-codex-connection/issues/06-work-chat-availability-continuation.md) | 补修与复验中 | 主聊天可用性、明确接续及旧请求归属；同工程同一真实聊天允许承接两个职责。 |
| 同上 | [07](portable-codex-connection/issues/07-persistent-pending-drafts.md) | completed | 草稿持久化、明确提交、跨标签去重及未知原请求保护。 |
| 同上 | [09](portable-codex-connection/issues/09-scoped-artifacts-access.md) | completed | 跨工作目录及项目的规则、素材和宿主访问证明，不能用同目录可读代替。 |
| 同上 | [12](portable-codex-connection/issues/12-independent-use-validation-docs.md) | 复核交付，保持开放 | 沿现有映射串联设置、主聊天、草稿及项目更换的一条完整链，只补验联动差项。 |
| 同上 | [13](portable-codex-connection/issues/13-project-binding-onboarding.md) | completed | 复用现有引导、稍后本地编辑、主聊天准备与独立副本保护。 |
| 同上 | [14](portable-codex-connection/issues/14-batch-chat-readiness.md) | 被替代 | 逐界面聊天创建/关联总览不再开发；业务成员、预算、部分失败和明确范围由主聊天08承接。 |
| [画布工作流](usability-and-integration/ticket-plan.md) | [02](usability-and-integration/issues/02-codex-entry-probe.md) | 独立插件调查 | 单文字目标的真实面板、身份、提交、状态及零图片回流；完整插件比较归工作流07。 |
| 同上 | [05](usability-and-integration/issues/05-canvas-natural-language-creation.md) | 验收复核 | 截图换风格及保留项单独验收；布局、文字创作和整图细节分别移交14–16。 |
| 同上 | [06](usability-and-integration/issues/06-representative-page-batch.md) | 整票阻塞 | 等待画布05整票完成；代表界面采用后扩展其余界面，此前未采用的代表稿不重判合格。 |
| 同上 | [07](usability-and-integration/issues/07-component-production-assembly.md) | completed | 复用主聊天03/04/07及奖励交付06，逐项核对原清单和整屏要求，不重开发制作装配。 |
| 同上 | [09](usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 验收复核 | 复用主聊天05/08/09；区分跨图工作流重叠与原生图片工具同时执行。 |
| 同上 | [10](usability-and-integration/issues/10-component-version-reuse.md) | 验收复核 | 单实例候选、采用、恢复和明确同步；首次制作或补缺不替代真实局部修订。 |
| 同上 | [13](usability-and-integration/issues/13-integrated-experience-acceptance.md) | 整票阻塞 | 核心流程改用工程主聊天；07已完成，仍等待06、09、10、14、15、16。代表批次、各创作起点及局部同步分别验收；插件采用由工作流07独立验收。 |
| 同上 | [14](usability-and-integration/issues/14-layout-adjustment.md) | 验收复核 | 保留内容的布局调整，承接原05对应起点，独立核对真实流程和质量。 |
| 同上 | [15](usability-and-integration/issues/15-text-visual-creation.md) | 验收复核 | 文字创作整体视觉稿，承接原05对应起点，独立核对真实流程和质量。 |
| 同上 | [16](usability-and-integration/issues/16-full-image-detail-edit.md) | 验收复核 | 整图局部细节修改，承接原05对应起点，独立核对真实流程和质量。 |
| [批次与界面收尾](workflow-reliability/ticket-plan.md) | [07](workflow-reliability/issues/07-plugin-entry-comparison.md) | 独立插件比较 | 等待画布02，承接完整同任务比较、插件采用收益及对应最终文档；能力不足仍保留未验。 |
| 同上 | [08](workflow-reliability/issues/08-implementation-acceptance-docs.md) | completed | 独立交付当前核心流程及分类证据文档；准确记录插件待比较，不等待07最终采用结论。 |

## 执行顺序与统计

1. 先核对主聊天与奖励交付的既有证据及旧票的实际差项，复用已有实现；需要新现场操作时另行确定具体范围，不继承旧样本调用许可。
2. 客户端设置、项目更换、聊天可用性、资料访问、草稿及引导可以分别复核；代表批次和单实例同步按各自业务前置推进。
3. 当前流程的文档同步不等待插件能力调查；插件同任务比较有其独立前置和验收，未完成时保持开放。
4. 只有确认的行为缺口才进入补开发，不把旧标签、缺少完成标记或已失败的历史样本直接当作待实现功能。

8份规格共138张票：当前123张`completed`、3张`wontfix`（被替代）、12张开放。本轮当前完成8票为连接02、04、05、07、09、13，画布07及工作流08。P06因实际到期与预检联动差项撤下Resolution、回到补修复验；此前9票完成为86c5c90b及之前的历史结论。被替代不计为验收通过。发布时115/3/20及16项可独立开始是发布快照，不作当前数量。

连接12独立复核已合入21a59e45，其历史第1/4/5项核对、第2/3/6项开放记录保留；P06现重新成为开放整票前置，不重启P12。当前开放的12票为连接06、12；画布02、05、06、09、10、13、14、15、16；工作流07。画布06等待05，画布13等待06、09、10、14、15、16（07已完成）；工作流07等待画布02且用户明确保留开放，等待完整插件能力。整票前置关系保留，未验条件按票维护。

当前产品源码为`a5dd39ba`，最后完整回归`final-regression`仍运行，尚无通过结论；此前84节点1461项及各修复窄回归分别适用，见[验证汇总](open-tasks-20261110/verification.md)。真实插件0.1.2已安装，早期Transport closed与[10:14凭据失效返回](open-tasks-20261110/plugin-read-target-02.json)分别保留；scope未实际成功验证，面板及单文字回流仍未确认，唯一文字业务已用0、图片0且图片未授权。凭据刷新补修当前tip`5b4edef9`已同步`112145aa`，专项14/14通过、独立两轴静态均0，仍未合root或部署。10:19[预检ready](open-tasks-20261110/target-text-preflight-02.response.json)发生在current-session10:03到期之后，代码仍保留最终到期拒绝门禁（静态核对/受控用例），本次未尝试实际业务；提前准备提示不准确；fresh独立TDD补修尚未合入。P09资料核验保持有效，不重做原诊断。范围与计数沿[零图片授权](open-tasks-20261110/zero-image-authorization.json)及[浏览器记录](open-tasks-20261110/browser-acceptance.md)。

基础功能44项、工作区统一21项、工作流对齐23项、工程主聊天10项、奖励透明续作2项的既有完成记录保持。旧验收中的历史失败、未勾条件和具体样本均保留，不由本索引改写。

## 核对边界

| 事实面 | 本轮状态 |
| --- | --- |
| 代码 | 本次索引同步不修改源码；当前a5dd39ba及原修复证据沿各票定位。 |
| 运行态 | 引用已有实际浏览器、宿主及授权记录；本次文档同步不执行产品操作，final-regression仍运行，不提前作结论。 |
| 文档 | changed-and-verified：核对任务编号、标签、依赖、完成标记、历史评论和本地链接。 |
| 规则 | verified-current：沿本地任务规则与已确认需求；未修改工作规则、hooks或领域决策。 |
| 记忆 | out-of-scope：没有授权写入记忆。 |
| 工作区 | verified-current：保留原有修改、工作树、工程、素材和证据，不清理或移动。 |
