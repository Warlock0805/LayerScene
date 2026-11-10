# 批次工作流实施与验收索引

核对日期：2026-11-10。当前文档依据发布基线 `1c15370e727f01ad49293ada5c40b8175c164d61`、[现行规格](../spec.md)、[适用映射](../requirements-map.md)与[已确认20项方案](../../spec-ticket-revision/review-plan.md)。代码静态核对与原证据复用记录见[W08文档验收](20261110-W08-acceptance.md)。下文运行提交、进程与时点均表示原证据采集环境，本次文档核对没有重跑真实业务或确认当前运行进程。

## 当前核心流程

1. 每个工程使用一个主聊天协调界面设计与组件制作，画布保留两种工作区。首次从聊天发起可核验当前聊天；从编辑器发起可明确“准备主聊天并开始”，或选择已有聊天。真实身份由有界挑战、原生宿主核验与工程归属建立；准备身份、批次业务确认和平台审批各自成立。当前决策为[ADR-0008](../../../docs/adr/0008-current-chat-coordination.md)，[ADR-0003](../../../docs/adr/0003-project-and-interface-conversations.md)与[ADR-0006](../../../docs/adr/0006-design-and-component-conversations.md)保留原理由，聊天组织沿0008调整。[ADR-0007](../../../docs/adr/0007-fresh-project-baseline.md)的新工程基线及原数据影响保持。
2. 一次批次确认冻结工程、界面与具体版本、清单、成员、普通文字、职责绑定、路线、逐件与总体额度、允许的成果操作及停止条件。业务批准不改变平台审批；新增成员、预算或工程影响需审阅新增部分。恢复沿原请求、原身份及原返回核对，未知不重新派发，暂停、停止和方向替换继续约束后续应用，各批准余量不互转。
3. 图片级协调者按冻结范围组织临时执行者生成、实际观察与审核；合格即停，完整原返回及原PNG保全。工程主聊天统一承接素材版本、补缺、图层与页级收尾。页级负责人持续核对全部普通文字、既有人工编辑及装配，普通文字保持独立可编辑；重复收尾不增层。单件合格、入库、实例已装配、文字已关联、整屏需调整及整屏合格分别展示，聊天结束不是整页完成依据。
4. 用户在当前界面任务摘要查看状态、额度、缺口和下一动作；异常先核对同一原请求。视图关闭、宿主中断、恢复、保存和导出按各自证据解释，保护原成果、具体版本及新编辑。完整小界面还须实际整屏对照、保存重开、导出与独立恢复；恢复副本使用自身素材和绑定，不继承原执行许可。
5. 本地完整编辑器地址为 `http://127.0.0.1:4325/`，产品服务由root维护。插件保持同一工程服务的薄入口。当前候选的限定单文字能力与完整任务承载分别判断；核心使用与本次文档交付继续成立，最终插件采用由工作流07的真实完整链路及操作收益决定。

## R01–R08当前结论

| 验收与任务 | 适用证据 | 结论与边界 |
| --- | --- | --- |
| R01 / [01](../issues/01-trusted-host-return.md) | [可信身份](01-implementation-check.md)、[真实零图回流](01-real-host-zero-delivery.md)、[主聊天专项矩阵](../../unified-project-coordination/evidence/06-acceptance-matrix.md) | completed。原限定工程真实回流、身份与拒绝证据保留；当前工程主聊天关系沿ADR-0008。绑定不授予图片或平台许可。 |
| R02 / [02](../issues/02-batch-authorization-execution.md) | [批次确认与暂停保护](02-batch-authorization-check.md)、[奖励最终验收](../execution/reward-takeover-20261109/25-final-acceptance.md) | completed。原范围一次业务确认持续执行；奖励停止旧批次、替代制作及单次alpha各沿独立批准，不合并或恢复旧额度。 |
| R03 / [03](../issues/03-page-text-assembly-closeout.md) | [持续页级收尾](03-page-closeout-check.md)、[零图实际收尾](01-real-host-zero-delivery.md)、奖励最终验收 | completed。历史零图整屏 `revise`、专项5层整屏 `revise` 与奖励7层整屏通过各自保持；文字及完成语义分层。 |
| R04 / [04](../issues/04-task-summary-recovery.md) | [任务恢复](04-task-summary-recovery.md)、[最终导航核对](04-final-upgrade-check.md)、专项矩阵E11/E17/E22/E25 | completed。原任务、未知、额度与下一动作及恢复保护分别有证据；Codex宿主重开与产品进程/Chrome冷重开分别核对。 |
| R05 / [05](../issues/05-production-scope-preservation.md) | [制作范围](05-production-scope-check.md)、[像素保留](05-pixel-preservation.md)、[奖励正式产物](../execution/reward-takeover-20261109/24-delivery-final-result.json) | completed。确定性保留及拒绝门禁成立，奖励弹窗框外完整RGBA差异0；模型质量沿各实际图像审核，不从像素检查推定。 |
| R06 / [06](../issues/06-complete-interface-delivery.md) | [受控完整交付](06-complete-interface-check.md)、[奖励最终验收](../execution/reward-takeover-20261109/25-final-acceptance.md)、[操作经验](../execution/reward-takeover-20261109/experience-log.md) | completed。奖励两件透明PNG、三文字、七层、整屏审核、保存重开、正式导出及独立恢复通过；产物14/14、冻结回归1471/1471。下载事件未确认、原源目录离线未实测等限制如下保留。 |
| R07 / [07](../issues/07-plugin-entry-comparison.md) | [受限调查](07-plugin-entry-investigation.md)、[成对比较口径](07-same-task-comparison.md)、[画布02](../../usability-and-integration/issues/02-codex-entry-probe.md) | 开放。完整同任务链、真实面板及操作收益未通过；已有调查只支持限定单文字能力。画布02整票是直接前置，奖励06已是完成基线。工作流07后续维护插件最终结论。 |
| R08 / [08](../issues/08-implementation-acceptance-docs.md) | 本索引、当前ADR适用关系、[文档验收](20261110-W08-acceptance.md) | 当前文档条件完成。逐项区分设计、实现及各类验收，保留历史和开放项；不等待插件比较，不关闭其他规格或父票。 |

## 分类证据及完整体验边界

| 事实面 | 已建立的适用结果 | 可核对依据与限制 |
| --- | --- | --- |
| 设计确认与代码实现 | 主聊天统一协调、独立职责/请求、批次冻结、唯一页级收尾、素材谱系与原任务保护已有实现。 | 决策以ADR-0008及各正式规格为准；本次仅静态核对模块与入口，不把源码存在当作新的运行证据。模块定位见W08验收。 |
| 受控公开行为与完整回归 | 工作流原固定 `a638312` 为1062/1062；奖励最终固定 `514b7087aa2d5443850b9da98f42e7ce18daab0d` 为120文件、1471/1471，失败/取消/跳过/todo均0、退出0、起止HEAD一致。 | [原固定验收](09-final-integration-check.md)、[奖励全量元数据](../../reward-solid-alpha/evidence/full-regression-07-run.json)。定向组有重叠，不累计计数；各结果只适用原固定源码、测试和环境，不代表本次并行实施增量全量通过。 |
| 真实宿主 | 主聊天专项10票完成，当前聊天接入、空闲唤起、离开视图继续及真实宿主重开后原owner恢复各有原生证据；奖励主聊天亦完成核验、诊断与原请求唤起。 | [专项矩阵](../../unified-project-coordination/evidence/06-acceptance-matrix.md)E1–E25、奖励最终验收。奖励alpha child完整回合因超大记录未读出，fork none沿执行报告，不声称取得完整子回合转录。 |
| 实际浏览器 | 专项根补缺、五场景51步、返回保存及新Chrome/产品进程冷重开已留证；奖励在固定4325原内置浏览器单标签完成批准、开始、画布修整、布局审核、保存重开、导出、正式文件选择器恢复及副本编辑。 | 专项E25及[奖励实际时点](../execution/reward-takeover-20261109/19-browser-actions.json)。浏览器操作、正式HTTP服务和受控DOM分别成立；旧背景events不完整限制保留。奖励下载事件30秒超时未确认，恢复使用正式交付目录同一备份。 |
| 真实图片与视觉质量 | 专项单次alpha1/1合格、根谱系7/7，组件2/2、文字3/3、5层，整屏 `revise`；奖励原C01 direct1+solid1、C02 direct1及新增C01 alpha1，实际累计4次，两新增透明件及整屏布局通过。 | 专项E23–E25；[奖励账本摘要](../execution/reward-takeover-20261109/22-final-image-ledger-summary.json)。原质量失败、未知、停止及批准分段保持，余量不转移。奖励C01近不透明内面的轻微色阶提示保留；底图与蒙层原 `unreviewed` 元数据不改为通过。 |
| 正式产物与完整体验 | 奖励原工程revision105、三文字/七层、四份原图、640×480预览、布局及433条目完整备份；独立副本revision107改为“金币 +200”后保存冷重开，原工程保持“金币 +100”、自身聊天归属和原字节。 | [正式产物14/14](../execution/reward-takeover-20261109/24-delivery-final-result.json)、[最终交付](../execution/reward-takeover-20261109/25-final-acceptance.md)及[操作记录](../execution/reward-takeover-20261109/experience-log.md)。真实源目录离线恢复未实测，仅沿隔离自动化；主动耗时缺项不估算，模型等待与软件修整单列。奖励完整交付不代表所有起点、并发和局部版本均通过，也不形成插件成对收益结论。 |

专项原产品 `1ff51266`、PID52896、revision108与奖励原运行 `87870f0`、PID34584均按当时记录解释；奖励运行src树与冻结 `514b708` 相同。W08没有启动或重启产品，不将历史进程信息当作当前服务状态。

## 后续责任与文档核验

R01–R06沿原已完成票及固定证据，R08仅关闭本票文档条件。R07仍须画布02完成后，核对完整承载、相同任务/输入/绑定起点/质量终点、真实提交回流及实际操作收益；候选受限时保留本地入口，07负责同步后续采用结论。连接、其他创作起点、跨图调度、局部版本及核心综合体验沿[20项方案](../../spec-ticket-revision/review-plan.md)各独立任务记录，不由本索引统一判定完成。

原[文档核验器](../execution/check-acceptance-docs.mjs)是2026-11-06冻结工具：它要求规格完整保留 `10383a9` 原文且只追加附录、仅接受原 `Status:` 形式、硬编码07依赖06及08依赖07。2026-11-10已确认发布修订规格和依赖，07改为画布02、08无前置，故该工具不能用于当前结构结论；其历史运行证据保留。此次对本票、当前索引和实际同步的docs执行本地链接、编号、分诊标签、依赖、完成状态、证据元数据及历史保留核对，结果见[W08验收](20261110-W08-acceptance.md)。总索引与适用映射由root在集成时维护，不把发布时开放快照当作W08的新依赖。

## 2026-11-06历史快照

以下全文中的“当前”“最终”“本轮”和开放状态均指2026-11-06至11-07采集阶段。原运行、干预、失败及当时限制保留；当前结论以上文及后来独立最终证据为准。

日期：2026-11-06。集成分支：`codex/workflow-reliability`。完整检查冻结于 `a638312204c0a7761f58d4549f40805f4a2d3d89`，源码、测试及运行资料与 `d54f9d3f598c5c3791dab86e276a4a0231ef0b05` 一致。规格：[批次执行、界面收尾与接入体验优化](../spec.md)。

### 历史结论

批次范围冻结、原协调者统一回写、唯一页级文字收尾、原任务状态汇总、范围与保留审核已实现。最终完整检查 **1062/1062 通过，0 失败、0 取消、0 跳过，退出 0**，见[固定版本验收](09-final-integration-check.md)、[原始日志](regression-04.log)和[执行元数据](regression-04-run.json)。任务 01–05 已按各自标准关闭；06–08 保持开放，整个规格仍有实际验收条件。

真实双职责零生图链路完成两原 PNG 与两条独立文字的回流、装配、保存和重开。最终应用在原 `http://127.0.0.1:4325/` 运行保存修复后，revision 仍为 56；原页面、素材、版本、文字及数量保持，本轮新增图片调用为 0。整屏文字对比不足，审核为 `revise`，导航和摘要准确显示“布局需调整”。过程包含开发代理纠正执行字段、指纹定义及素材对应的干预，操作成本保留在原记录。

### 历史验收状态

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

### 历史真实宿主与最终应用

独立工程为 `82304035-e1f4-4d1d-9503-f25d275c85c3`，技术页为 `a0e6f8fe-e37e-43fd-9813-166284704c12`。原分析、原批次及三轮页级收尾的过程见[实际操作记录](../execution/zero-interaction-log.json)和[真实零图报告](01-real-host-zero-delivery.md)。首次身份准备、批次业务确认与平台审批分别记录；正常工程消息沿已批准范围执行。

[最终应用核对](04-final-upgrade-check.md)、[原始 JSON](../execution/zero-final-application-verification.json)和[服务记录](../execution/final-application-service-run.json)证明：实际应用 `87e2bd2` 的产品内容与 `d54f9d3` 一致，保存后在同一地址、原数据目录重启并重开；两 PNG 原字节与具体版本、两独立文字及原两页保持。反复只读核对仍为 4 个实例、3 个版本、2 个历史生成任务、3 个原页级收尾请求，目标页新增生成任务和图片调用均为 0。

导航和任务中心显示合格图片 2/2、装配 2/2、文字关联 2/2，下一动作能进入原批次并返回画布。当前整屏因为文字可读性需要调整，布局为 `revise`，收尾为 `needs_adjustment`。图片单件合格、已装配与整屏合格分别记录。

实际过程包含网络受限后核对原执行、纠正原生 `hostId` 与机器名的混用、明确工作流指纹算法、核对两素材名称与版本，以及补充首次放置标记。原请求、原执行者和原返回保持，页面图层由原协调流程完成。原始依据还包括[绑定核验](../execution/zero-binding-verification.json)、[分析资料核验](../execution/zero-analysis-diagnostic-verified.json)、[原生宿主字段](callback-host.md)与[指纹契约](workflow-fingerprint.md)。新指引的实际使用效果须由后续任务证据证明。

自动审批拒绝过两条额外主聊天信息转发，理由为超出零生图正常工程消息范围，均未送达，相关披露已停止。正常已批准工程消息完成了零图回流；业务确认及本地记录不改变平台审批判断。

### 历史回归与独立审查

| 运行 | 固定版本与原始证据 | 结果 |
| --- | --- | --- |
| 首轮完整 | `cf5c90f`；[日志](final-regression.log)、[元数据](final-regression-run.json) | 1055 项，926 通过、128 失败、1 取消，退出 1 |
| 默认沙箱中断 | `16cbe57`；[日志](final-integration-regression.log)、[中断记录](final-integration-sandbox-interruption.json) | 本机 HTTP `EACCES` 后停止，退出 -1；没有完整套件结论 |
| 第三轮完整 | `16cbe57`；[日志](regression-03.log)、[元数据](regression-03-run.json) | 1060 项，1056 通过、4 失败，退出 1 |
| 最终完整 | `a638312`；[日志](regression-04.log)、[元数据](regression-04-run.json) | 1062/1062 通过，0 失败、0 取消、0 跳过，退出 0；测试耗时 757722.2484 ms |

[首轮归因](review-final-failures.md)、[范围夹具迁移](review-fixture-migration.md)和[原两项 P2 修复](review-fixes.md)保留各版本的具体证据。[第三轮修复](review-regression-03-fixes.md)和[画布保存等待](review-canvas-cleanup.md)记录真实异步终点及两处保存边界：连接记录有界重试同一次原子替换；原请求索引经工程和完整不可变引用核对后复用。身份拒绝、持续保存受阻、错误归属和损坏记录继续保持原边界。

[Spec 初轮复核](review-spec-f81e181-independent.md)确认原两项 P2 已解决，[Standards 初轮复核](review-standards-f81e181-independent.md)无可行动发现；最终 `d54f9d3` 新差异的[Spec 复核](review-spec-d54f9d3-independent.md)与[Standards 复核](review-standards-d54f9d3-independent.md)均为 0 项。第三轮身份 500 与协调等待失败未保全低层状态，后续受控故障注入不补造原瞬时根因。完整运行、定向检查、静态复核、真实宿主和视觉质量分别给出结论。

### 历史后续实施条件

用户已批准新样本与额度；任务 06 的原聊天领取执行权被平台审批拒绝。用户要求当前开发聊天统一负责，不接受去其他聊天补发确认；按[当前聊天接入](../current-session-plan.md)先开发并验证可信同会话身份与零图片直接交付，旧请求和暂停批次保留。原代表稿保持未采用，续页保持暂停，旧额度不转作新样本许可。完整样本通过后，任务 07 仍需具备同任务入口和真实操作记录，才能判断插件的便利程度；安装、限定读取和队列投递不形成采用结论。

恢复继续原请求；未知先核对，暂停与撤销约束后续应用，迟到结果保护当前人工编辑。持续工程、恢复副本、素材及历史预算保持。批次业务确认只覆盖冻结工程、成员、文字、额度、成果操作和停止条件，平台审批独立生效。

### 历史文档与工作区收尾

需求正文保持原文，任务编号、依赖和 `ready-for-agent` 标签保持。任务 01–05 顶部记录 `Resolution: completed`，06–08 继续开放。运行[只读校验脚本](../execution/check-acceptance-docs.mjs)：`node .scratch/workflow-reliability/execution/check-acceptance-docs.mjs --open=06,07,08`，检查结果见[最终文档核对](../execution/final-doc-check.json)。该脚本验证引用、需求正文、编号、依赖、标签及状态，业务验收由上述证据承担。

本轮八个已合并开发工作区的核验和移除结果见[工作区收尾](../execution/worker-worktree-closeout.json)，剩余修复工作区已按最终检查结果完成[独立收尾](../execution/fixer-worktree-closeout.json)。用户原工作区和分支保留。最终检查后的交付记录及任务状态更新不改变已验证的源码、测试和运行资料。

## 2026-11-10单文字现场补充

0.1.2真实MCP工具恢复读取，用户额外批准的原接入单次续期已核验保存；唯一文字请求已实际回流，经完整编辑器明确采用、保存及同地址产品/浏览器冷重开，revision119仅目标文字内容改变。见[单文字真实链](../../open-tasks-20261110/zero-text-01.real-chain.md)。实际MCP Apps面板仍待观察，画布02保持开放；本条不构成工作流07的完整同任务承载或操作收益证据，不改变任何图片质量结论。
