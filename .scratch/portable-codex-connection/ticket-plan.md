# 用户连接与绑定任务索引

Status: ready-for-agent

依据：[规格](spec.md)、[工程主聊天方案](../unified-project-coordination/spec.md)及[跨规格适用关系](../spec-ticket-applicability.md)。任务编号01–14保持，现行目标、前置和验收以各独立任务的当前适用范围为准。

## 当前任务集合

| 编号 | 任务 | 当前工作 | 前置与承接 |
| --- | --- | --- | --- |
| 01 | [项目与规划聊天手动绑定闭环](issues/01-client-interface-feasibility.md) | 被替代 | 由主聊天01/02承接 |
| 02 | [Codex客户端定位与兼容设置](issues/02-local-client-connection-projects.md) | 验收复核 | 已完成的主聊天02 |
| 03 | [界面聊天按需绑定与统一业务路由](issues/03-submission-preflight-routing.md) | 被替代 | 由主聊天01/02/04承接 |
| 04 | [管理操作超时与原结果恢复](issues/04-management-timeout-reconciliation.md) | 验收复核 | 已完成的主聊天02/05 |
| 05 | [更换工程对应的 Codex 项目](issues/05-change-engine-codex-project.md) | 验收复核 | 当前主聊天身份核验 |
| 06 | [工作聊天失效检查与接续](issues/06-work-chat-availability-continuation.md) | 验收复核 | 已完成的主聊天02/05 |
| 07 | [待提交草稿保存与恢复](issues/07-persistent-pending-drafts.md) | 验收复核 | 当前主聊天路由及草稿服务 |
| 08 | [图片与组件运行环境准备](issues/08-image-component-runtime-setup.md) | completed | 沿原完成 |
| 09 | [跨项目资料定位与访问检查](issues/09-scoped-artifacts-access.md) | 验收复核 | 已完成的主聊天01 |
| 10 | [稳定的数据位置与既有目录接入](issues/10-stable-local-data-location.md) | completed | 沿原完成 |
| 11 | [数据目录迁移与失败恢复](issues/11-data-location-migration-recovery.md) | completed | 沿原完成 |
| 12 | [独立使用全流程验收与文档同步](issues/12-independent-use-validation-docs.md) | 综合验收与文档 | 02、04、05、06、07、09、13及原08/10/11 |
| 13 | [工程开始引导与稍后绑定](issues/13-project-binding-onboarding.md) | 引导范围同步与验收 | 已完成的主聊天02 |
| 14 | [批量聊天准备与就绪范围确认](issues/14-batch-chat-readiness.md) | 被替代 | 由主聊天08承接 |

## 执行顺序

- 02、04、05、06、07、09、13可以分别复核已有实现和证据；不再等待01、03、14的旧默认绑定及逐界面建聊。
- 12汇总上述适用结果，保留08、10、11的原完成证据；缺少现场验证或存在行为差项时继续开放，不用文档同步代替验收。
- 01、03、14使用`wontfix`表示旧方案被替代，不填写`Resolution: completed`。兼容路径、旧请求、原操作和未满足的历史条件保留。
- 当前阶段先复核，不把旧标签或缺少完成标记直接转换成补开发。发现具体缺口后按实际范围安排修复，不新增图片许可。

## 需求承接

| 原决策 | 现行适用关系 |
| --- | --- |
| 工程引导、本地先编辑及稍后选择 | 13复用主聊天02；独立副本重新引导及数据保护保持。 |
| 默认两次点击预填及手动发送 | 只保留兼容路径；当前接入以主聊天01/02为准。 |
| 规划先绑定、逐界面编辑聊天准备 | 由同一工程主聊天的内部职责承接，不再建立逐界面长期聊天前置。 |
| 准备与业务范围分别核对 | 仅核验或恢复连接不派发业务；明确准备主聊天并开始执行本次已确认任务。 |
| 批量总览、部分失败与就绪范围 | 业务范围由主聊天08及已有批次服务承接，原批准和未知保护继续有效。 |

历史58条用户故事及C01–C21编号在规格中保留追踪，适用关系按本索引和独立任务核对；不要求重新完成已退出默认流程的全部旧操作后，才允许当前核心功能使用。
