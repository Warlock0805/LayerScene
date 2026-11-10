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
- 07承接完整同任务比较、插件采用收益及最终插件结论文档；用户明确保留开放，等待完整能力。插件0.1.2已安装但此前真实工具Transport closed、10:14最新只读为“连接凭据已失效，请刷新编辑器”，实际面板、单文字业务及完整比较仍未通过，见[现场记录](../open-tasks-20261110/browser-acceptance.md)。
- 08不等待07，也不关闭07；核心使用、核心综合验收与插件比较独立。
- [20项确认方案](../spec-ticket-revision/review-plan.md)与[发布核验](../spec-ticket-revision/publication-validation.json)保留发布快照；当前证据沿各票和[需求映射](requirements-map.md)。[零图片授权](../open-tasks-20261110/zero-image-authorization.json)记录唯一文字业务已用0、图片0且未授权；本次索引同步不新增产品操作。

## 奖励样本交付验收

2026-11-09：任务06真实奖励确认弹窗交付及独立恢复通过，冻结514b708全量1471/1471、正式产物14/14；见[最终验收](execution/reward-takeover-20261109/25-final-acceptance.md)。本轮完成该奖励交付及其必要组件续作；该段为2026-11-09奖励交付历史；当前任务08已完成文档交付，任务07继续开放。
当前跨规格124 completed、3 wontfix、11 open，本轮9票完成；P06时效补修合入3c19afad后按票内口径恢复完成，P12七张整票前置重新成立但自身2/3/6仍开放，见[跨规格状态](../spec-ticket-applicability.md)。插件0.1.2真实宿主重载后已读取同一目标；额外批准1次原接入续期已核验保存。唯一文字请求u02-zero-text-20261110-4097515c-01已真实回流，本地明确采用、保存及同地址冷重开通过；实际MCP Apps面板仍未观察，U02保持开放。文字1/1、图片0且图片未授权，见[现场记录](../open-tasks-20261110/zero-text-01.real-chain.md)。a5dd全套1468与旧84全套1461、插件14、TTL139及合后14分别适用。
