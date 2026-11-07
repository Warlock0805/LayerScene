# 工程主聊天专项验收矩阵

适用规格：[工程主聊天与分层执行规格](../spec.md)，任务：[06](../issues/06-acceptance-docs.md)。本文核对代码基线为集成 `04adb00bd907f3bdc6cfb3a074aa2e38cd9b4e6c`；真实证据随 `a519c45` 整合，03 零新增接续修复为 `0de0ed0`，随后集成 10 的历史组件只读展示。文档交付提交及之后的新增验收由对应提交和下方增量记录追溯。矩阵不降低 A01 至 A13 的要求。

## 证据与结论规则

- `pass`：所列范围已有可核对证据；不外推到该编号未覆盖的范围。
- `fail`：已观察到与验收要求不符的产品行为或样本质量；保留具体失败及后续处理。
- `unverified`：必要真实条件未发生、未操作或证据不足。软件测试通过不会自动改为真实验收通过。
- **受控**：公开 HTTP、工程应用服务、编辑器模块及外部替身；证明确定性规则。**正式服务**：在 4325 使用实际应用接口及持久工程；仍不等于浏览器点击或真实宿主执行。**真实宿主**：原生身份、原请求、实际回合及认证回写。**实际浏览器**：真实页面操作及返回画布。**真实图片**：实际工具调用、同次原对象与原 PNG、真实视觉审核。
- 下表当前代码均指上述集成基线；“来源版本”标出切片原验证版本。不同测试组有重叠，不累计成唯一测试数。历史证据只用于其原适用行为。

## 隔离样本与批准

| 样本 | 范围与可核对身份 | 当前结果与用途 |
| --- | --- | --- |
| 主聊天专项 | 工程 `dc7daf79-1057-486a-8633-ed49b722933c`；主聊天 `01a1b40e-a7d4-7b20-9b74-a8a631366c26` | 两职责接入及零图片回流；三张 640×480 源图的来源见 [special-source-map.json](special-source-map.json)。 |
| 三图四件 | [样本与停止条件](../samples/sample-plan.md)、[批准](../samples/approval.json)、[完整确认](../samples/confirmation-receipt.json) | 用户批准新专项最多 7 次：teal 两件各 direct 1 次；teal2/C01 direct 1 次；amber/C01 direct 1、solid 1、alpha 2 次。不得跨件转移；合格即停，不为取得 alpha 证据制造失败。 |
| teal 原图片任务 | 图片任务 `41662392-e731-4970-a8df-876797540a9a`，owner `/root/runtime_teal_image` | 实际 direct 2 次：C01 质量未通过且达到 1 次上限；C02 原 PNG 1254×1254 合格入库。工作流结束、1/2 合格、缺 C01，不能认定全部合格。父级核对见 [03-parent-receipt-verification.json](03-parent-receipt-verification.json)。 |
| 空闲自动唤起 | 工程 `02bedf9f-2850-4110-8b82-ff5d1e3877e7`，主聊天 `01a1b481-3191-75f2-94b8-bdb0ead32d80` | 零图片文字请求 `a60531ca-3bf3-4547-95e7-fbcaf1c2d2cc` 自动进入实际回合，浏览器采用“空闲唤起已验证”后保存重开 revision 6。 |
| 已有 PNG 装配副本 | 工程 `18bd83cc-b36d-4c63-8664-b9f2a8e9cd6b`，来源归档 `47b2e382-a5a0-42ce-9653-98be5c954a3d` | 两件合格原 PNG、14 条独立文字、17 个对象；整屏实际审核 `revise`。revision 60 保存重开与浏览器导出均已取证；只证明装配与保护，不证明本轮生图。 |
| 历史保护 | 未开始夹具 `2c76b7b1-2d4d-445a-b639-e2974751dcd2`；未知夹具 `f2a79ce2-8e5c-403c-8c76-308fc9721d86`；独立副本 `d24954e0-d6ea-4f87-87bb-71208b0786ec` | 正式服务及实际浏览器验证停止、未知拒绝、历史编辑与副本隔离；夹具聊天不是独立核验的真实历史宿主。首次选择的新真实主聊天接入单独记录。 |

本次核对时真实图片已用 2/7，尚有 teal2/C01 1 次及 amber/C01 最多 4 次，共最多 5 次，按原阶段和停止条件使用。此数字是本快照，不是新调用许可。后续实际消耗须追加原工具和原账本证据后更新，不能以 `actualCalls:null` 推断为 0。

## A01 至 A13

| 编号 | 来源版本与证据类型 | 已核对的结果及证据 | 当前结论 | 尚未满足的条件 |
| --- | --- | --- | --- | --- |
| A01 | 01：`873e67b`；02 首次选择及候选优先级已进入当前集成。受控、真实宿主、实际浏览器；首次选择新增证据已随 `a519c45` 合入。 | 当前聊天通过原生挑战承担两个内部职责；两工作区同一主聊天、重复领取拒绝、错身份拒绝见 [01-current-session.md](01-current-session.md)、[01-real-bindings.json](01-real-bindings.json)。首次选择现有聊天已实际核验 ready，见下方新增证据 E1。 | 已接入与选择路径 `pass`；编辑器自动创建路径 `unverified`。 | “准备主聊天并开始”当前创建入口只打开预填，仍需宿主选择项目及发送；尚无第三方服务自动创建、核验、绑定并执行原任务的真实契约与全链证据。不得把选择现有聊天等同自动创建。 |
| A02 | 01：`873e67b`；02 路由/续期/候选优先级已进入当前集成。受控、真实宿主、正式服务、实际浏览器。 | 同一真实主聊天完成设计和组件零图片回流、保存重开，见 [01-real-design-return.json](01-real-design-return.json)、[01-real-editing-return.json](01-real-editing-return.json)、[01-saved-reopen.json](01-saved-reopen.json)。真实 busy 队列见 [02-desktop-queue-probe.json](02-desktop-queue-probe.json)、[02-desktop-observation.json](02-desktop-observation.json)。空闲原业务自动回合、原认证完成及浏览器采用见 [02-idle-native-turns.json](02-idle-native-turns.json)、[02-idle-business-result.json](02-idle-business-result.json)、[02-idle-browser-adopt-reopen.jpg](02-idle-browser-adopt-reopen.jpg)。 | 两类回流、忙时排队、空闲业务唤起 `pass`；真实离线组合 `unverified`。 | 真实离线提示、任务保留与恢复原请求的组合证据。诊断曾需纠正原代码转义，该纠正单独记录，不能描述为从未干预的诊断全链。 |
| A03 | 08：`3c01f64` 及同步提交已进入当前集成。受控、真实零图片分析、正式服务；登记证据已随 `a519c45` 合入。 | 三图来源、系列顺序、去重、完整确认及逐图清单已有批准与真实分析，见 [08-real-analysis-claims.json](08-real-analysis-claims.json)、[08-teal2-analysis-completion-receipt.json](08-teal2-analysis-completion-receipt.json)、[08-amber-analysis-completion.json](08-amber-analysis-completion.json)。受控包边界及原确认映射见 [任务08](../issues/08-multi-image-scheduling.md)、[协议](../../../docs/component-batch-scheduling.md)。三图正式登记 200、重复不发许可见 E3。 | 清单与确认准备 `pass`；剩余图片任务真实最小包交付 `unverified`。 | teal2、amber 创建后，核对各自真实 owner 仅接收本图资料及完整确认引用，保留源摘要、revision、任务包和实际领取对应证据。 |
| A04 | 03、08 软件进入当前集成。受控；teal 单图真实图片；多图登记正式服务。 | 同图 C01 后 C02 原 owner 顺序及结束回执见 [03-teal-image-final-receipt.json](03-teal-image-final-receipt.json)、[03-parent-receipt-verification.json](03-parent-receipt-verification.json)。同系列、实际依赖、最多两项及设计/制作共享容量受控验证见 [任务08](../issues/08-multi-image-scheduling.md)。 | 单图顺序与受控调度 `pass`；实际多图调度/并发 `unverified`。 | 独立系列必须取得真实 owner 和图片工具的开始、结束区间及原许可，核对最大同时占用和实际容量。三个条目登记、两个代理名称、请求排队不构成并发证据。 |
| A05 | 03 direct；07：`13b2d45` 所含隔离与阶段上限进入当前集成。受控、真实 direct 图片。 | teal/C02 direct 合格即停；C01 真实质量失败到原 1 次上限保留缺件，见 [03-teal-image-c01-visual-review.json](03-teal-image-c01-visual-review.json)、[03-teal-image-c02-visual-review.json](03-teal-image-c02-visual-review.json)、[03-parent-receipt-verification.json](03-parent-receipt-verification.json)。最小 alpha 包、唯一许可、全新执行者、原阶段上限及能力不足拒绝见 [07-isolated-alpha-protocol.md](07-isolated-alpha-protocol.md)。 | direct 行为 `pass`；真实 alpha 隔离 `unverified`。C01 素材质量 `fail`，系统到限停止正确。 | 只在 amber 实际 direct 失败且 solid 合格后验证真实 alpha；每次新上下文、最小完整冻结参数、唯一许可、同次返回保全及真实审核齐备。若原停止条件未产生合法回退，该路径继续未验证。 |
| A06 | 03、05 状态修复 `67a2566`、07、08 已在当前集成。受控、正式服务、真实 owner 与图片。 | teal 两成员由同一图级 owner 处理，父级只核对归属、数量、同次完整对象与原 PNG 字节；C02 原图入库，图级回执分别记录 workflowEnded/allQualified/missing，见 [03-parent-receipt-verification.json](03-parent-receipt-verification.json)。未知/保存失败/质量失败的受控规则见 [03-software-and-acceptance.md](03-software-and-acceptance.md)、[05-history-recovery.md](05-history-recovery.md)。 | 图级单写及两次真实 direct 回流 `pass`；真实浏览器最终质量终态复核与透明回退回流 `unverified`。 | 最新质量失败投影须由实际浏览器复核；同次 alpha 原对象、PNG、短回执与原 owner 接收尚缺。正式服务的未知/保存受阻路径按已有受控证据标识，不冒充真实工具故障。 |
| A07 | 04：`1ede3c0`，最终证据合入 `3adb99e` 及后续集成。受控、正式服务、实际浏览器、已有正式 PNG。 | 两件合格素材与整屏 `revise` 同时可见；独立文字、显示框和层级可改，原 PNG 摘要及尺寸保持；三次 no-op 收尾不增层且保留 redo，见 [04-real-noop-closeout.json](04-real-noop-closeout.json)、[04-real-redo-after-closeout.jpg](04-real-redo-after-closeout.jpg)。revision 60 保存重开及真实浏览器导出见 [04-final-save-reopen.json](04-final-save-reopen.json)、[04-final-browser-export.json](04-final-browser-export.json)、[04-browser-final-reopen.jpg](04-browser-final-reopen.jpg)。 | 本编号的软件与样本验收 `pass`；样本整屏质量为需要调整。 | 当前装配为局部成果，不声明整屏定稿。专项新图回流后的完整组合仍随其前序验收推进；不重复推翻已有合格 PNG 与有效装配证据。 |
| A08 | 02、05、09、10 当前集成；09 合并点 `fa39771`。受控、真实身份续期/零图片回流，部分实际浏览器。 | 唯一领取、竞争、迟到结果、恢复幂等与旧归属见 [02-coordinator-routing.md](02-coordinator-routing.md)、[05-history-recovery.md](05-history-recovery.md)、[10-history-protection.md](10-history-protection.md)。原绑定续期与请求保留见 [02-editing-renew2-complete.json](02-editing-renew2-complete.json)。实际原分析在升级后同 callback 完成见 [03-teal-analysis-real.json](03-teal-analysis-real.json)。用户切回实施聊天后，同一主聊天后台完成新的零图片组件请求，见 E5；不把切换时刻附近的前一设计回合作为在途跨切换证据。 | 受控恢复、真实原请求续期及视图关闭后的后台零图片执行 `pass`；宿主退出重开一次继续及真实 owner 恢复组合 `unverified`。 | 真实退出/重开 Codex 不能以服务冷重启代替。须观察中断提示、一次继续、真实 list_agents 原 owner 核对、同一 owner 接续及原预算。宿主重开若工具 pipe 变化，当前需主代理保存工程后在 4325 以新 pipe 重启普通 Node；没有自动发现 pipe 的结论。 |
| A09 | 01、04、10 当前集成。受控、正式服务、实际浏览器；副本新增摘要已随 `a519c45` 合入。 | 跨工程及伪造身份拒绝、历史冻结版本/批准/原认证保护见 [01-current-session.md](01-current-session.md)、[10-history-protection.md](10-history-protection.md)。真实装配人工编辑、撤销重做及原 PNG 保留见 A07。未开始停止 200、重复 200、未知停止 409，见 [10-real-service-stop.json](10-real-service-stop.json)、[10-browser-stopped-page.jpg](10-browser-stopped-page.jpg)。独立副本编辑、导出与刷新重开、不继承原执行权见 E2。原奖励文件 SHA 不变见 E4。 | 所列保护与副本流程 `pass`；真实历史主聊天更换后旧 owner 迟到交付组合 `unverified`。 | 主聊天接续与旧认证晚归的受控证据已覆盖规则，真实组合尚待取证；独立副本的新主聊天不授予原请求执行权。 |
| A10 | 01、04 已正式闭合；02、03、05、09、10 当前集成。实际浏览器与受控分别记录。 | 两工作区零图片请求、输入错误、候选采用、草稿返回见 [01-real-design-advice.jpg](01-real-design-advice.jpg)、[01-real-draft-restored.jpg](01-real-draft-restored.jpg)；装配、导入失败、导出和重开见 A07；空闲回流比较采用见 A02；首次选择和历史副本见 E1/E2；用户切回后的后台组件候选已完成，见 E5，实际浏览器已比较采用并保存刷新到 revision 22，见 E5。 | 已有浏览器切片 `pass`；完整生产/恢复/替换组合 `unverified`。 | 03 已批准制作原由正式 API 提交，不能记录为浏览器点击成功；原任务草稿的 0 新增调用恢复投影已由 `0de0ed0` 修复，受控集成复验 3/3，见 [03-zero-call-continuation.md](03-zero-call-continuation.md)；实际浏览器仍待复核。仍缺更新后的质量失败终态、真实多图/alpha、一次继续及方向替换实际浏览器全链。 |
| A11 | 当前集成，历史各服务记录对应当时实际代码。正式服务、保存核对、测试执行记录。 | 固定产品地址 `http://127.0.0.1:4325/`；主代理保存后升级，执行记录见 [实施状态](../execution-state.md)、[04-before-upgrade-saved.json](04-before-upgrade-saved.json)、[05-before-software-upgrade.json](05-before-software-upgrade.json)。各任务受控验证使用临时工程及临时端口，未另开产品地址。 | 截至本矩阵核对 `pass`。 | 后续每次升级仍须保存已打开工程、保留素材，在原地址由主代理维护；本结论不替未来升级预先验收。 |
| A12 | 本文档提交已同步 `04adb00bd907f3bdc6cfb3a074aa2e38cd9b4e6c`。文档与任务记录核对。 | 逐项区分证据类型、代码基线、样本质量与功能结论；01/04 按已有证据闭合，其余含未验证项的任务保留开放。使用文档见 [当前聊天](../../../docs/current-session.md)、[组件](../../../docs/component-generation.md)、[调度](../../../docs/component-batch-scheduling.md)、[装配](../../../docs/scene-assembly.md)、[方向替换](../../../docs/direction-replacement.md)。 | 本次证据整理 `pass`；最终交付 `unverified`。 | 主代理完成剩余必需验收后更新矩阵、任务 Comments 与最终代码版本，再决定关闭。06 不填写 Resolution。 |
| A13 | 09：`f90acd2`、`723bf1a`，合并点 `fa39771`。受控 HTTP 与真实编辑器模块。 | 明确目标及依赖、direct/solid/alpha 下一派发门禁、原返回入旧版本、草稿/备选不触发替换、新方向预算独立、质量失败与替换共同投影均通过受控验证，见 [任务09](../issues/09-direction-replacement.md)、[方向替换](../../../docs/direction-replacement.md)。最终交叠 47/47，质量投影最小交叠 6/6 及新增断言 1/1。 | 软件规则 `pass`；实际在途替换与浏览器组合 `unverified`。 | 已批准专项的真实图片工具在途时提交替换；核对受影响后续停止、未受影响独立项继续、同次原返回保全及真实审核入旧版本、人工画布不变、保存重开。只有预留/领取而无实际工具开始不能作为在途调用证据。 |

## 新增真实证据

E1 至 E5 由主代理采集，已随 `a519c45` 合入并在本工作树核对。下列证据链接均相对本矩阵，保留原采集时间。只引用公开摘要，不复制凭据、完整私有信封或大块图片返回。

| 标识 | 文件与时间 | 实际覆盖 |
| --- | --- | --- |
| E1 | [02-first-selection-final-binding.json](02-first-selection-final-binding.json)（2026-11-07T06:15:15.741Z）、[02-first-selection-native-turns.json](02-first-selection-native-turns.json)（06:15:11.540Z）、[02-first-selection-binding-ready.jpg](02-first-selection-binding-ready.jpg) | 实际浏览器主动选择未绑定聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4`，原生打开精确挑战后原操作 ready，工程 revision 18。首次打开路径错误通过显式消息纠正，保留同一操作；不证明自动创建或未干预的首次挑战全链。 |
| E2 | [10-browser-copy-verified.json](10-browser-copy-verified.json)（2026-11-07T06:05:50.983Z） | 副本 revision 16 文字“独立副本文案·浏览器”、编辑/撤销/保存/导出/返回/刷新；7 个归档文件摘要有效，原素材未变，`originalRequestAuthorityInherited:false`。 |
| E3 | [08-real-batch-registration.json](08-real-batch-registration.json)（2026-11-07T06:08:01.122Z） | 正式三图批次 `232b0755-3ad2-484f-b7ec-8031fef4cd63` 登记 200；teal2 复用 teal/C02，三图四件原范围与完整确认保持，`dispatchGranted:false`。不证明并发或剩余图片实际开始。 |
| E4 | [reward-protection-after-routing.json](reward-protection-after-routing.json)（2026-11-07T06:11:33.186Z） | 原奖励工程 `82304035-e1f4-4d1d-9503-f25d275c85c3` revision 63、SHA-256 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c` 与接手基线相同。未打开或恢复。原暂停、未知请求和批准见 [reward-protection-baseline.json](reward-protection-baseline.json)。 |
| E5 | [05-native-view-switch.json](05-native-view-switch.json)、[05-background-native-turns.json](05-background-native-turns.json)（2026-11-07T06:24:45.374Z）、[05-background-zero-result.json](05-background-zero-result.json)（06:24:49.239Z） | 用户 06:19:01Z 确认打开验收聊天并切回实施聊天；其后原组件请求 `3c719a73-a4b0-4086-a9fd-080c7b4d65d6` 在同一主聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4` 于 06:22:57–06:24:08 自动完成，candidate `4027b314-84b6-48f2-8eec-a3786f718989`、revision 21。两职责同一主聊天，原历史执行权保持隔离；[05-background-adopt-verified.json](05-background-adopt-verified.json) 及 [05-browser-background-adopt-reopen.jpg](05-browser-background-adopt-reopen.jpg) 证明实际比较采用后保存刷新到 revision 22，样式、几何及原 PNG 保持，原历史执行权未继承。证明视图关闭后后台执行，不证明真实宿主退出重开或在途回合跨越切换时刻。 |

## 必要未完成项

1. 编辑器自动创建主聊天并执行原已确认任务的实际支持路径；真实离线保留与恢复提示。
2. 03 原任务 0 新增调用继续草稿及实际质量失败终态的浏览器复核。
3. 剩余批准范围内的真实多图最小包、同系列顺序、独立系列实际开始/结束及容量；合法回退条件下的每次全新 alpha 隔离和原返回回流。
4. 已有视图关闭后后台零图片执行证据；真实 Codex 宿主退出/重开后一次继续仍待验证，核对原 owner、attempt、返回、锁及预算；真实主聊天接续后的旧请求回流组合。
5. 真实工具在途的方向替换、旧版本接收与独立项继续，以及实际浏览器操作与保存重开。
6. 后续证据与最终代码版本合入、对应定向检查及完整组合核对。必需条件仍不满足时，任务继续开放并逐项保留原因。
