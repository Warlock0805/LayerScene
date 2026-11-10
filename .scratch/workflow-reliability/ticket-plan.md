# 批次执行与界面收尾任务索引

发布状态：已发布。依据：[规格](spec.md)及[跨规格适用关系](../spec-ticket-applicability.md)。分诊标签与完成状态分别维护，01–06沿既有完成记录，07/08保留开放。

## 当前任务集合

| 编号 | 任务 | 当前工作 | 直接前置 |
| --- | --- | --- | --- |
| 01 | [用已有 PNG 验证真实授权与回写入口](issues/01-trusted-host-return.md) | completed | 沿原完成 |
| 02 | [一次批次确认持续执行到成果提交](issues/02-batch-authorization-execution.md) | completed | 沿原完成 |
| 03 | [组件完成后持续补齐普通文字与界面装配](issues/03-page-text-assembly-closeout.md) | completed | 沿原完成 |
| 04 | [从界面任务摘要安全核对与恢复原任务](issues/04-task-summary-recovery.md) | completed | 沿原完成 |
| 05 | [明确制作覆盖并验证保留要求](issues/05-production-scope-preservation.md) | completed | 沿原完成 |
| 06 | [完成一个小界面的真实创作交付闭环](issues/06-complete-interface-delivery.md) | completed | 沿原完成 |
| 07 | [插件完整同任务比较与采用结论](issues/07-plugin-entry-comparison.md) | 独立插件比较 | 画布02整票完成 |
| 08 | [当前核心流程与证据文档同步](issues/08-implementation-acceptance-docs.md) | 文档与结论同步 | 无，可独立开始 |

## 执行与验收

- 01–06沿既有完成记录。08可独立开始，准确同步核心流程、分类证据和未验状态即可完成其文档交付。
- 07等待[画布02](../usability-and-integration/issues/02-codex-entry-probe.md)最小插件调查整票完成；06已是完成基线，不列新增阻塞边。
- 07承接完整同任务比较、插件采用收益及最终插件结论文档；候选不支持或未验证时保持相应状态，不把调查结束记为完整比较通过。
- 08不等待07，也不关闭07；核心使用、核心综合验收与插件比较独立。
- 发布依据为[20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)。本次仅发布规格和任务修订，不启动开发、聊天、服务操作或图片调用；后续先复用既有实现和证据，确有行为缺口才补修。

## 奖励样本交付验收

2026-11-09：任务06真实奖励确认弹窗交付及独立恢复通过，冻结514b708全量1471/1471、正式产物14/14；见[最终验收](execution/reward-takeover-20261109/25-final-acceptance.md)。本轮完成该奖励交付及其必要组件续作；任务07插件入口比较和任务08的当前文档同步保持各自状态。
