# 规格与任务适用关系

核对日期：2026-11-10。需求依据为已确认的[工程主聊天规格](unified-project-coordination/spec.md)、[方案确认](unified-project-coordination/design-review.md)及[ADR-0008](../docs/adr/0008-current-chat-coordination.md)。本索引只组织跨规格关系，不另行定义产品行为。

上一轮索引整理的任务计数、历史评论保护及本地链接结果见[原验证记录](spec-ticket-applicability-check.json)。本次规格正文及逐条映射见[拆分审阅方案](spec-ticket-revision/review-plan.md)与[本次验证](spec-ticket-revision/verification.json)；拟议切片确认前，下面的17张开放票及135张总数仍是已发布状态。

## 当前使用规则

- 每个工程使用一个主聊天，界面设计与组件制作是内部业务职责；新任务不再要求每个界面建立长期编辑聊天。
- 当前聊天接入、编辑器准备主聊天并开始、选择已有主聊天及明确接续，以工程主聊天规格为准。被动打开、仅核验身份或恢复连接不授予新的业务及图片许可。
- 原手动预填及分职责聊天保留兼容和历史查询边界。它们不再作为新主流程的开发前置，也不因新入口通过而取得旧流程已验收的结论。
- 身份核验、跨工程隔离、原请求唯一性、未知结果核对、预算保护、暂停和方向替换、独立副本执行权隔离继续有效。
- 组件制作、装配和多图调度复用已合入实现。已有受控、真实宿主、浏览器和图片证据按具体条件映射；不同来源、版本、创作起点或并发条件不得互相冒充。

## 开放任务的处置

“验收复核”表示已有实现记录，需要核对当前适用范围及证据；不保证所有原条件已满足。发现具体行为缺口后才安排对应修复。“被替代”采用现有 `wontfix` 标签，不填写 `Resolution: completed`。

| 规格 | 编号 | 当前工作 | 保留范围或承接依据 |
| --- | --- | --- | --- |
| [用户连接与绑定](portable-codex-connection/ticket-plan.md) | [01](portable-codex-connection/issues/01-client-interface-feasibility.md) | 被替代 | 默认手动预填绑定由主聊天01/02承接；旧手动路径保留兼容事实，不继续作为默认入口开发。 |
| 同上 | [02](portable-codex-connection/issues/02-local-client-connection-projects.md) | 验收复核 | 客户端定位、版本、兼容设置仍有效；使用当前接入验证设置作用。 |
| 同上 | [03](portable-codex-connection/issues/03-submission-preflight-routing.md) | 被替代 | 每界面长期编辑聊天及其准备路由由主聊天01/02/04承接；内部双职责和旧请求保护保持。 |
| 同上 | [04](portable-codex-connection/issues/04-management-timeout-reconciliation.md) | 验收复核 | 有限等待、原操作核对和保存失败恢复；复用主聊天02/05，不重建状态机。 |
| 同上 | [05](portable-codex-connection/issues/05-change-engine-codex-project.md) | 验收复核 | 更换Codex项目仍需独立核对；更换主聊天证据不能代替项目迁移。 |
| 同上 | [06](portable-codex-connection/issues/06-work-chat-availability-continuation.md) | 验收复核 | 主聊天可用性、明确接续及旧请求归属；同工程同一真实聊天允许承接两个职责。 |
| 同上 | [07](portable-codex-connection/issues/07-persistent-pending-drafts.md) | 验收复核 | 草稿持久化、明确提交、跨标签去重及未知原请求保护。 |
| 同上 | [09](portable-codex-connection/issues/09-scoped-artifacts-access.md) | 验收复核 | 跨工作目录及项目的规则、素材和宿主访问证明，不能用同目录可读代替。 |
| 同上 | [12](portable-codex-connection/issues/12-independent-use-validation-docs.md) | 综合验收与文档 | 按现行入口重建适用映射，旧C19/C20/C21中的默认手动流程和批量建聊不作为当前门槛。 |
| 同上 | [13](portable-codex-connection/issues/13-project-binding-onboarding.md) | 引导范围同步与验收 | 复用现有引导、稍后本地编辑、主聊天准备与独立副本保护。 |
| 同上 | [14](portable-codex-connection/issues/14-batch-chat-readiness.md) | 被替代 | 逐界面聊天创建/关联总览不再开发；业务成员、预算、部分失败和明确范围由主聊天08承接。 |
| [画布工作流](usability-and-integration/ticket-plan.md) | [02](usability-and-integration/issues/02-codex-entry-probe.md) | 独立插件调查 | 主聊天原生接入证据用于核心入口；插件面板及完整插件能力仍是独立待验范围。 |
| 同上 | [05](usability-and-integration/issues/05-canvas-natural-language-creation.md) | 验收复核 | 两工作区、截图改造、布局、文字创作和整图细节修改仍有效。 |
| 同上 | [06](usability-and-integration/issues/06-representative-page-batch.md) | 验收复核 | 代表界面采用后扩展其余界面；此前未采用的代表稿不重判合格。 |
| 同上 | [07](usability-and-integration/issues/07-component-production-assembly.md) | 验收复核 | 复用主聊天03/04/07及奖励交付06，逐项核对原清单和整屏要求，不重开发制作装配。 |
| 同上 | [09](usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 验收复核 | 复用主聊天05/08/09；区分跨图工作流重叠与原生图片工具同时执行。 |
| 同上 | [10](usability-and-integration/issues/10-component-version-reuse.md) | 验收复核 | 单实例候选、采用、恢复和明确同步；首次制作或补缺不替代真实局部修订。 |
| 同上 | [13](usability-and-integration/issues/13-integrated-experience-acceptance.md) | 综合体验验收 | 核心流程改用工程主聊天；代表批次、各创作起点及局部同步仍分别验收。插件采用结论单列。 |
| [批次与界面收尾](workflow-reliability/ticket-plan.md) | [07](workflow-reliability/issues/07-plugin-entry-comparison.md) | 独立插件比较 | 保留同任务比较，不是核心功能使用门槛；未取消，也未宣称插件采用成功。 |
| 同上 | [08](workflow-reliability/issues/08-implementation-acceptance-docs.md) | 文档与结论同步 | 当前流程可先同步；R07未决仅保留相应插件结论，完整闭票仍须满足适用条件。 |

## 执行顺序与统计

1. 先核对主聊天与奖励交付的既有证据及旧票的实际差项，复用已有实现；需要新现场操作时另行确定具体范围，不继承旧样本调用许可。
2. 客户端设置、项目更换、聊天可用性、资料访问、草稿及引导可以分别复核；代表批次和单实例同步按各自业务前置推进。
3. 当前流程的文档同步不等待插件能力调查；插件同任务比较有其独立前置和验收，未完成时保持开放。
4. 只有确认的行为缺口才进入补开发，不把旧标签、缺少完成标记或已失败的历史样本直接当作待实现功能。

8份规格共135张票：115张保留原 `completed`，3张按本次范围确认标记 `wontfix`（被替代），17张保留开放。其中11张为已有实现的验收复核、2张为引导/综合体验范围同步与验收、2张为综合验收/文档、2张为独立插件调查或比较。该统计不把被替代计为验收通过。

基础功能44项、工作区统一21项、工作流对齐23项、工程主聊天10项、奖励透明续作2项的既有完成记录保持。旧验收中的历史失败、未勾条件和具体样本均保留，不由本索引改写。

## 核对边界

| 事实面 | 本轮状态 |
| --- | --- |
| 代码 | out-of-scope：只调整规格、任务和索引；已有实现沿各票证据定位，不新增功能。 |
| 运行态 | out-of-scope：不重启产品、不重新执行现场业务或图片调用，不新增运行通过结论。 |
| 文档 | changed-and-verified：核对任务编号、标签、依赖、完成标记、历史评论和本地链接。 |
| 规则 | verified-current：沿本地任务规则与已确认需求；未修改工作规则、hooks或领域决策。 |
| 记忆 | out-of-scope：没有授权写入记忆。 |
| 工作区 | verified-current：保留原有修改、工作树、工程、素材和证据，不清理或移动。 |
