# 批次执行与界面收尾任务索引

发布状态：已发布。依据：[规格](spec.md)及[跨规格适用关系](../spec-ticket-applicability.md)。分诊标签与完成状态分别维护，01–06沿既有完成记录，08已完成当前文档交付，07保留开放。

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
| 08 | [当前核心流程与证据文档同步](issues/08-implementation-acceptance-docs.md) | completed | 当前文档范围完成，不关闭07 |

## 执行与验收

- 当前8票为7张completed、1张开放。01–06沿既有完成，08按当前核心流程、分类证据与未验状态完成文档交付。
- 07等待[画布02](../usability-and-integration/issues/02-codex-entry-probe.md)最小插件调查整票完成；06已是完成基线，不列新增阻塞边。
- 07承接完整同任务比较、插件采用收益及最终插件结论文档。用户明确保留开放，等待完整能力。插件0.1.2已通过真实面板读取单文字目标。唯一原请求已回流，候选经完整编辑器采用、保存、冷重开，真实插件工具可查询已完成和已采用。更新版真实面板的导航与面板提交仍待核验，U02保持开放。见[单文字回流](../open-tasks-20261110/zero-text-01.real-chain.md)、[真实面板](../open-tasks-20261110/u02-real-side-panel.md)及[返回入口](../open-tasks-20261110/u02-editor-return-review.md)。
- 08不等待07，也不关闭07；核心使用、核心综合验收与插件比较独立。
- [20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)保留发布快照。当前证据沿各票、[需求映射](requirements-map.md)和[逐票验收](../open-tasks-20261110/acceptance-status.md)。

## 奖励样本交付验收

2026-11-09：任务06真实奖励确认弹窗交付及独立恢复通过，冻结514b708全量1471/1471、正式产物14/14；见[最终验收](execution/reward-takeover-20261109/25-final-acceptance.md)。本轮完成该奖励交付及其必要组件续作；该段为2026-11-09奖励交付历史；当前任务08已完成文档交付，任务07继续开放。
当前跨规格124 completed、3 wontfix、11 open，本轮9票完成。P12七张前置已完成。清洁配置、真实项目更换、同绑定续期与后继诊断已验。原草稿重审后开始一次，唯一原请求仍待核对，第三及第六项保持开放。见[现场链](../open-tasks-20261110/p12-existing-binding-recovery-live.md)和[提交反馈复验](../open-tasks-20261110/p12-draft-dispatch-review.md)。 不同固定源码的完整回归及专项结果见[验证汇总](../open-tasks-20261110/verification.md)。
