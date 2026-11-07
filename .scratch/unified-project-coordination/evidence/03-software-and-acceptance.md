# 单图组件协调软件验证

日期：2026-11-07。任务：[03](../issues/03-image-coordination.md)。实现分支：`codex/upc-03`；已同步集成 `1ede3c0`，同步提交 `8af7b53`。普通文字分类排除修复为 `14185b8`，单图主体为 `d14dcb1`，最终补充以本证据所在提交为准。

## 公开行为

- 一个已批准源图、清单与 revision、界面版本及原批次对应一个持久图片任务。原逐件 request/task 与内部 `C01` 契约映射保留，图级 owner/runId 贯穿同图全部成员，后续成员复用同一个实际委派回执和执行者。
- 同图按权威清单顺序处理。未保存、未审核、未知调用及保存阻塞不越过；实际质量失败沿原 `advance` 达到一次上限后保留 `budget_exhausted` 缺件，原 owner 可以继续下一件。
- 调用仍由原 `advance` 直接回执授予唯一 attempt 许可，原 `accept-return` 核对同次原对象、原 PNG、摘要及保存归属，原审核与交付服务负责合格投影和入库。图片任务只维护职责、映射和回执，没有另一套可消费预算。
- 父级通过图片任务公开查询读取进度和一次短回执；所有成员确定终态后核对合格原素材摘要，分别报告 `workflowEnded`、`allQualified`、数量及缺件。原有效单件审核直接复用。
- 已有完整批次 v2 确认通过原绝对路径和摘要绑定；服务保留完整回执，核对本图修订、五列成员与当前文件。相同确认幂等，持锁后保持原绑定。
- 普通文字可通过本图来源、摘要、实际成员和明确类别排除语句对应已冻结的“标题”“说明”等描述。原五列表保持；错源、空成员、错误成员及未明确排除均拒绝。
- 执行详情显示图片任务、原 owner、原成员映射和回执；未知与保存受阻分别表达。原逐字普通文字排除和历史 `component-execution-v1` 继续有效。

## TDD 与验证

公开请求/工程服务 seam 沿已确认规格。失败观察依次覆盖旧逐件协议、缺少保存阻塞操作、缺少图级回执，以及有效本图分类排除被拒绝；随后实现对应行为。质量失败达到已批准上限的补充测试直接验证原工作流与图片顺序的组合边界。

全部测试使用独立临时工程、`listen(0)` 和受控外部队列、返回及观察，不启动产品服务，不调用图片工具。

| 范围 | 结果 | 原始日志 |
| --- | --- | --- |
| 8 文件组合：单图协调、连续生产、参考分析、状态面板、具体版本修订、共享调度及原队列接续/回写 | 47/47，进程退出 0 | [03-software-tests.txt](03-software-tests.txt) |
| 最终单图公开行为：同 owner、两件 direct 合格回流、保存/未知恢复、完整回执、一次上限质量失败后的局部交付 | 5/5，进程退出 0 | [03-image-coordination-tests.txt](03-image-coordination-tests.txt) |
| 最终历史/图片级协议实际队列进程接续、执行面板故障状态及原本机回写 | 15/15，进程退出 0 | [03-final-continuation-tests.txt](03-final-continuation-tests.txt) |

日志中的测试范围存在重复，不将三组相加作为唯一用例数量。最终单图日志使用补充后的源代码；队列接续日志覆盖新旧协议及最终指令。分析单文件另经 13/13 验证，其覆盖包含在组合日志中。

## 真实执行入口与验收边界

操作顺序与完整请求字段见 [单图组件协调协议](../../../docs/component-image-coordination.md)。主代理沿现有原批次创建制作后，查询 `GET /api/projects/:projectId/image-coordination` 获取实际图片任务与最新 `taskPackage.path/sha256`，在首次 claim 前将根树专项完整确认绑定到该图；随后将该包与限定原 callback 派给一名图片协调者。图级 owner 继续原 reference、initialize、advance、image-started、accept-return、真实审核及 completed。同图第二件交回同一 owner。

专项样本实际使用根树 `E:/LayerScene/.scratch/unified-project-coordination/samples/confirmation-receipt.json`，其 `listingPath` 必须使用该文件 entries 内的根树原路径，不能用工作树副本替代。文件级 SHA-256 在实际绑定时读取原文件计算，内部 `receipt_sha256` 是另一字段。

真实产品服务、宿主与图片由主代理统一验收。此软件验证不能证明真实生图质量或真实图片调用；任务 03 保持开放，待 teal 两件真实 direct 保存、实际单件观察、原 PNG 回流与浏览器证据。完整透明回退及多图调度分别由任务 07、08 衔接；原奖励工程保持原状态。

内置组件规则仍是 `black-white-pair-ui-assets-2026-10-27`，指纹 `b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24`。本次应用层协议复用其既定图片级职责、透明优先路线及原事务，没有改写冻结规则资源或全局 skill。
