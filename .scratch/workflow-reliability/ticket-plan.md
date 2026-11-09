# 批次执行与界面收尾任务索引

发布状态：已发布。规格：[批次执行、界面收尾与接入体验优化](spec.md)。

八项任务均使用 `ready-for-agent` 标签。任务正文及验收条件以各独立任务文件为准；标签表示可交给智能体实施，不表示已经实施或验收通过。

## 任务与依赖

| 编号 | 任务 | 直接阻塞项 | 对应验收 |
| --- | --- | --- | --- |
| 01 | [用已有 PNG 验证真实授权与回写入口](issues/01-trusted-host-return.md) | 无 | R01 |
| 02 | [一次批次确认持续执行到成果提交](issues/02-batch-authorization-execution.md) | [01](issues/01-trusted-host-return.md) | R02 |
| 03 | [组件完成后持续补齐普通文字与界面装配](issues/03-page-text-assembly-closeout.md) | 无 | R03 |
| 04 | [从界面任务摘要安全核对与恢复原任务](issues/04-task-summary-recovery.md) | 无 | R04 |
| 05 | [明确制作覆盖并验证保留要求](issues/05-production-scope-preservation.md) | 无 | R05 |
| 06 | [完成一个小界面的真实创作交付闭环](issues/06-complete-interface-delivery.md) | [02](issues/02-batch-authorization-execution.md)、[03](issues/03-page-text-assembly-closeout.md)、[04](issues/04-task-summary-recovery.md)、[05](issues/05-production-scope-preservation.md) | R06，整合 R01–R05 |
| 07 | [用同一完整任务比较插件与本地入口](issues/07-plugin-entry-comparison.md) | [06](issues/06-complete-interface-delivery.md) | R07 |
| 08 | [同步设计、实施与实际验收结论](issues/08-implementation-acceptance-docs.md) | [07](issues/07-plugin-entry-comparison.md) | R08 |

## 开始顺序

初始可开始 01、03、04、05。01 先验证宿主路径，02 才落实该路径上的批次执行；03、04、05 复用已有可独立操作的工程及服务边界，不依赖新的授权方案完成本身的公开行为验证。06 承担这些切片在真实入口的组合验收，07 使用该完整任务作为对照基线，08 依据最终流程和接入取舍结论收尾。

01 得出不支持结论时可以结束能力调查，但不等于 R01 通过；02 仅能采用真实核验可用的路径。受影响的宿主执行部分保留阻塞，其他独立切片继续。07 同样可交付受限调查结论，该结论不表示插件采用成功。

## 执行与完成

每项任务覆盖可独立验证的用户行为，复用已有工程状态、公开接口、可见反馈及测试边界。按照依赖推进，仅在本项验收全部满足后填写完成记录。原规格及此前任务的未验证场景分别保持原状态。

任务发布不启动开发、生图、消息发送、插件安装或服务操作。

## 奖励样本交付验收

2026-11-09：任务06真实奖励确认弹窗交付及独立恢复通过，冻结514b708全量1471/1471、正式产物14/14；见[最终验收](execution/reward-takeover-20261109/25-final-acceptance.md)。本轮完成该奖励交付及其必要组件续作；任务07插件入口比较和任务08的跨入口取舍保持各自状态。
