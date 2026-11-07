# 批次工作流实施与验收索引

日期：2026-11-06。集成分支：`codex/workflow-reliability`。完整检查冻结于 `a638312204c0a7761f58d4549f40805f4a2d3d89`，源码、测试及运行资料与 `d54f9d3f598c5c3791dab86e276a4a0231ef0b05` 一致。规格：[批次执行、界面收尾与接入体验优化](../spec.md)。

## 当前结论

批次范围冻结、原协调者统一回写、唯一页级文字收尾、原任务状态汇总、范围与保留审核已实现。最终完整检查 **1062/1062 通过，0 失败、0 取消、0 跳过，退出 0**，见[固定版本验收](09-final-integration-check.md)、[原始日志](regression-04.log)和[执行元数据](regression-04-run.json)。任务 01–05 已按各自标准关闭；06–08 保持开放，整个规格仍有实际验收条件。

真实双职责零生图链路完成两原 PNG 与两条独立文字的回流、装配、保存和重开。最终应用在原 `http://127.0.0.1:4325/` 运行保存修复后，revision 仍为 56；原页面、素材、版本、文字及数量保持，本轮新增图片调用为 0。整屏文字对比不足，审核为 `revise`，导航和摘要准确显示“布局需调整”。过程包含开发代理纠正执行字段、指纹定义及素材对应的干预，操作成本保留在原记录。

## 验收状态

| 验收与任务 | 已验证结果与主要证据 | 判定及适用边界 |
| --- | --- | --- |
| R01 / [01](../issues/01-trusted-host-return.md) | [身份与拒绝](01-implementation-check.md)、[过期反馈](01-expired-connection-check.md)、[真实零图回流](01-real-host-zero-delivery.md)、[最终实际核对](../execution/zero-final-application-verification.json) | 完成。真实限定工程回流、身份及平台边界已验证；开发干预和整屏需调整的结果分别保留 |
| R02 / [02](../issues/02-batch-authorization-execution.md) | [一次批次与暂停保护](02-batch-authorization-check.md)；真实原批次冻结两版本、两文字及 0 次新增上限并完成非生成收尾 | 完成。原范围内没有逐件再次要求同一业务批准；真实新图片按 06 另验 |
| R03 / [03](../issues/03-page-text-assembly-closeout.md) | [持续页级收尾](03-page-closeout-check.md)、[零图契约](03-zero-image-host-contract.md)、[原请求与实际收尾](01-real-host-zero-delivery.md) | 完成。原负责人持续处理缺口并提交实际整屏审核；当前 `needs_adjustment` 与布局 `revise` 明确保留，本项允许需要调整的终点 |
| R04 / [04](../issues/04-task-summary-recovery.md) | [原任务恢复](04-task-summary-recovery.md)、[当前页及历史额度](04-summary-context-history-check.md)、[视觉状态](04-visual-review-summary-check.md)、[实际导航与下一动作](04-final-upgrade-check.md) | 完成。当前页、原批次、额度、缺口及下一动作与原记录一致；保存重开与服务重启保持，公开回归覆盖未知、失败和迟到保护 |
| R05 / [05](../issues/05-production-scope-preservation.md) | [制作覆盖](05-production-scope-check.md)、[视觉保留门禁](05-visual-preservation-check.md)、[实际像素](05-pixel-preservation.md)、[消费者与最终修复](review-regression-03-fixes.md) | 完成。确定性素材证明精确保留及范围外保护，保留失败阻止采用；真实模型质量依批准样本另判 |
| R06 / [06](../issues/06-complete-interface-delivery.md) | [完整受控交付](06-complete-interface-check.md) 17/17、[预览](06-controlled-preview.png)、[摘要](06-controlled-summary.json)；真实零图前置已成立；[新样本实际记录](06-reward-real-run.md) | 开放。用户已批准奖励确认弹窗每件 2 次、合计 4 次；新页、基线、真实分析与批次冻结成立。原协调聊天领取执行权被平台审批拒绝，实际生成 0，原批次暂停；质量、完整交付及独立恢复待验收 |
| R07 / [07](../issues/07-plugin-entry-comparison.md) | [插件能力调查](07-plugin-entry-investigation.md)、[协议目录](07-plugin-protocol-inventory.json)、[会话工具目录](07-plugin-session-tools.json)、[同任务比较口径](07-same-task-comparison.md) | 开放。当前候选仅支持限定单文字目标；完整任务承载不支持，真实面板、完整回流与操作收益未验证；保留本地入口 |
| R08 / [08](../issues/08-implementation-acceptance-docs.md) | 当前索引、规格进度、[双职责决策](../../../docs/adr/0006-design-and-component-conversations.md)、[运行基线](../../../docs/adr/0007-fresh-project-baseline.md)及各固定证据 | 开放。已同步当前状态；依赖 07 和真实完整样本的后续结论 |

01–05 的关闭依据包括各项公开行为检查及最终完整套件，真实宿主切片单独核对。[此前完整回归](../../usability-and-integration/evidence/15-final-implementation-check.md)适用于其历史固定版本；此前规格及父任务的其他场景保持原状态。本轮各组定向检查彼此重叠，不相加为完整套件数。

## 真实宿主与最终应用

独立工程为 `82304035-e1f4-4d1d-9503-f25d275c85c3`，技术页为 `a0e6f8fe-e37e-43fd-9813-166284704c12`。原分析、原批次及三轮页级收尾的过程见[实际操作记录](../execution/zero-interaction-log.json)和[真实零图报告](01-real-host-zero-delivery.md)。首次身份准备、批次业务确认与平台审批分别记录；正常工程消息沿已批准范围执行。

[最终应用核对](04-final-upgrade-check.md)、[原始 JSON](../execution/zero-final-application-verification.json)和[服务记录](../execution/final-application-service-run.json)证明：实际应用 `87e2bd2` 的产品内容与 `d54f9d3` 一致，保存后在同一地址、原数据目录重启并重开；两 PNG 原字节与具体版本、两独立文字及原两页保持。反复只读核对仍为 4 个实例、3 个版本、2 个历史生成任务、3 个原页级收尾请求，目标页新增生成任务和图片调用均为 0。

导航和任务中心显示合格图片 2/2、装配 2/2、文字关联 2/2，下一动作能进入原批次并返回画布。当前整屏因为文字可读性需要调整，布局为 `revise`，收尾为 `needs_adjustment`。图片单件合格、已装配与整屏合格分别记录。

实际过程包含网络受限后核对原执行、纠正原生 `hostId` 与机器名的混用、明确工作流指纹算法、核对两素材名称与版本，以及补充首次放置标记。原请求、原执行者和原返回保持，页面图层由原协调流程完成。原始依据还包括[绑定核验](../execution/zero-binding-verification.json)、[分析资料核验](../execution/zero-analysis-diagnostic-verified.json)、[原生宿主字段](callback-host.md)与[指纹契约](workflow-fingerprint.md)。新指引的实际使用效果须由后续任务证据证明。

自动审批拒绝过两条额外主聊天信息转发，理由为超出零生图正常工程消息范围，均未送达，相关披露已停止。正常已批准工程消息完成了零图回流；业务确认及本地记录不改变平台审批判断。

## 回归与独立审查

| 运行 | 固定版本与原始证据 | 结果 |
| --- | --- | --- |
| 首轮完整 | `cf5c90f`；[日志](final-regression.log)、[元数据](final-regression-run.json) | 1055 项，926 通过、128 失败、1 取消，退出 1 |
| 默认沙箱中断 | `16cbe57`；[日志](final-integration-regression.log)、[中断记录](final-integration-sandbox-interruption.json) | 本机 HTTP `EACCES` 后停止，退出 -1；没有完整套件结论 |
| 第三轮完整 | `16cbe57`；[日志](regression-03.log)、[元数据](regression-03-run.json) | 1060 项，1056 通过、4 失败，退出 1 |
| 最终完整 | `a638312`；[日志](regression-04.log)、[元数据](regression-04-run.json) | 1062/1062 通过，0 失败、0 取消、0 跳过，退出 0；测试耗时 757722.2484 ms |

[首轮归因](review-final-failures.md)、[范围夹具迁移](review-fixture-migration.md)和[原两项 P2 修复](review-fixes.md)保留各版本的具体证据。[第三轮修复](review-regression-03-fixes.md)和[画布保存等待](review-canvas-cleanup.md)记录真实异步终点及两处保存边界：连接记录有界重试同一次原子替换；原请求索引经工程和完整不可变引用核对后复用。身份拒绝、持续保存受阻、错误归属和损坏记录继续保持原边界。

[Spec 初轮复核](review-spec-f81e181-independent.md)确认原两项 P2 已解决，[Standards 初轮复核](review-standards-f81e181-independent.md)无可行动发现；最终 `d54f9d3` 新差异的[Spec 复核](review-spec-d54f9d3-independent.md)与[Standards 复核](review-standards-d54f9d3-independent.md)均为 0 项。第三轮身份 500 与协调等待失败未保全低层状态，后续受控故障注入不补造原瞬时根因。完整运行、定向检查、静态复核、真实宿主和视觉质量分别给出结论。

## 后续实施条件

用户已批准新样本与额度；任务 06 的原聊天领取执行权被平台审批拒绝。用户要求当前开发聊天统一负责，不接受去其他聊天补发确认；按[当前聊天接入](../current-session-plan.md)先开发并验证可信同会话身份与零图片直接交付，旧请求和暂停批次保留。原代表稿保持未采用，续页保持暂停，旧额度不转作新样本许可。完整样本通过后，任务 07 仍需具备同任务入口和真实操作记录，才能判断插件的便利程度；安装、限定读取和队列投递不形成采用结论。

恢复继续原请求；未知先核对，暂停与撤销约束后续应用，迟到结果保护当前人工编辑。持续工程、恢复副本、素材及历史预算保持。批次业务确认只覆盖冻结工程、成员、文字、额度、成果操作和停止条件，平台审批独立生效。

## 文档与工作区收尾

需求正文保持原文，任务编号、依赖和 `ready-for-agent` 标签保持。任务 01–05 顶部记录 `Resolution: completed`，06–08 继续开放。运行[只读校验脚本](../execution/check-acceptance-docs.mjs)：`node .scratch/workflow-reliability/execution/check-acceptance-docs.mjs --open=06,07,08`，检查结果见[最终文档核对](../execution/final-doc-check.json)。该脚本验证引用、需求正文、编号、依赖、标签及状态，业务验收由上述证据承担。

本轮八个已合并开发工作区的核验和移除结果见[工作区收尾](../execution/worker-worktree-closeout.json)，剩余修复工作区已按最终检查结果完成[独立收尾](../execution/fixer-worktree-closeout.json)。用户原工作区和分支保留。最终检查后的交付记录及任务状态更新不改变已验证的源码、测试和运行资料。
