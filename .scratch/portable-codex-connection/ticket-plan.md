# 用户连接与绑定任务索引

Status: ready-for-agent

依据：[规格](spec.md)、[工程主聊天方案](../unified-project-coordination/spec.md)及[跨规格适用关系](../spec-ticket-applicability.md)。任务编号01–14保持，现行目标、前置和验收以各独立任务的当前适用范围为准。

## 当前任务集合

| 编号 | 任务 | 当前工作 | 前置与承接 |
| --- | --- | --- | --- |
| 01 | [项目与规划聊天手动绑定闭环](issues/01-client-interface-feasibility.md) | 被替代 | 由主聊天01/02承接 |
| 02 | [客户端设置与实际可用反馈](issues/02-local-client-connection-projects.md) | 验收复核 | 无，可独立开始 |
| 03 | [界面聊天按需绑定与统一业务路由](issues/03-submission-preflight-routing.md) | 被替代 | 由主聊天01/02/04承接 |
| 04 | [有限等待与同一原操作恢复](issues/04-management-timeout-reconciliation.md) | 验收复核 | 无，可独立开始 |
| 05 | [更换工程Codex项目](issues/05-change-engine-codex-project.md) | 验收复核 | 无，可独立开始 |
| 06 | [主聊天失效检查与明确接续](issues/06-work-chat-availability-continuation.md) | 验收复核 | 无，可独立开始 |
| 07 | [草稿保存与唯一提交](issues/07-persistent-pending-drafts.md) | 验收复核 | 无，可独立开始 |
| 08 | [图片与组件运行环境准备](issues/08-image-component-runtime-setup.md) | completed | 沿原完成 |
| 09 | [跨项目资料访问核验](issues/09-scoped-artifacts-access.md) | 验收复核 | 无，可独立开始 |
| 10 | [稳定的数据位置与既有目录接入](issues/10-stable-local-data-location.md) | completed | 沿原完成 |
| 11 | [数据目录迁移与失败恢复](issues/11-data-location-migration-recovery.md) | completed | 沿原完成 |
| 12 | [独立使用的一条完整接续链](issues/12-independent-use-validation-docs.md) | 综合验收与文档 | 连接02、连接04、连接05、连接06、连接07、连接09、连接13整票完成 |
| 13 | [工程引导与稍后本地编辑](issues/13-project-binding-onboarding.md) | 引导范围同步与验收 | 无，可独立开始 |
| 14 | [批量聊天准备与就绪范围确认](issues/14-batch-chat-readiness.md) | 被替代 | 由主聊天08承接 |

## 执行与验收

- 02、04、05、06、07、09、13可独立开始，共7项；12等待上述7票整票完成，只串联一条独立使用接续链及联动差项。
- 08、10、11复用原完成范围，01、03、14保留被替代的`wontfix`，不计为验收通过；已完成依据不是新增阻塞边。
- 已有实现先核对适用证据，真实项目更换、客户端设置和跨项目访问各自取证，不用聊天接续或同目录可读代替。
- 发布依据为[20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)。本次仅发布规格和任务修订，不启动开发、聊天、服务操作或图片调用；后续先复用既有实现和证据，确有行为缺口才补修。

## 需求承接

| 原决策 | 现行适用关系 |
| --- | --- |
| 工程引导、本地先编辑及稍后选择 | 13复用主聊天02；独立副本重新引导及数据保护保持。 |
| 默认两次点击预填及手动发送 | 只保留兼容路径；当前接入以主聊天01/02为准。 |
| 规划先绑定、逐界面编辑聊天准备 | 由同一工程主聊天的内部职责承接，不再建立逐界面长期聊天前置。 |
| 准备与业务范围分别核对 | 仅核验或恢复连接不派发业务；明确准备主聊天并开始执行本次已确认任务。 |
| 批量总览、部分失败与就绪范围 | 业务范围由主聊天08及已有批次服务承接，原批准和未知保护继续有效。 |

历史58条用户故事及C01–C21编号在规格中保留追踪，适用关系按本索引和独立任务核对；不要求重新完成已退出默认流程的全部旧操作后，才允许当前核心功能使用。
