# 工程主聊天专项验收矩阵

适用规格：[工程主聊天与分层执行规格](../spec.md)，任务：[06](../issues/06-acceptance-docs.md)。本文核对集成基线为 `b3587bd564f180846768bd4994d7aa8778bf6c09`；产品版本 `13cf8b6` 包含原版本展示修复 `7b07d42`。01、03、04、09、10已按各自正式条件关闭，两轴最终复核均通过。当前仍待真实宿主退出重开与一次原owner继续、amber审核及批次收尾、合法真实alpha。矩阵保留A01至A13原验收要求。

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
| 已有 PNG 装配副本 | 工程 `18bd83cc-b36d-4c63-8664-b9f2a8e9cd6b`，来源归档 `47b2e382-a5a0-42ce-9653-98be5c954a3d` | 两件合格原 PNG、14 条独立文字、17 个对象；整屏实际审核 `revise`。revision 60 正式保存重开、revision 62 实际浏览器保存导出与刷新重开均已取证；只证明装配与保护，不证明本轮生图。 |
| 历史保护 | 未开始夹具 `2c76b7b1-2d4d-445a-b639-e2974751dcd2`；未知夹具 `f2a79ce2-8e5c-403c-8c76-308fc9721d86`；独立副本 `d24954e0-d6ea-4f87-87bb-71208b0786ec` | 正式服务及实际浏览器验证停止、未知拒绝、历史编辑与副本隔离；夹具聊天不是独立核验的真实历史宿主。首次选择的新真实主聊天接入单独记录。 |

本次核对时真实图片已用 4/7：teal 两次、teal2 一次、amber direct 一次。前三次已真实审核（teal/C01 失败到限、teal/C02 与 teal2/C01 合格）；amber 原返回已保存，仍待审核。账面尚有 amber solid 1 次、alpha 最多 2 次，只有真实质量失败及合格中间图等原阶段条件满足后才可使用；不得为获取回退证据追加调用。此数字是本快照，不是新调用许可。后续实际消耗须追加原工具和原账本证据后更新，不能以 `actualCalls:null` 推断为 0。

## A01 至 A13

| 编号 | 来源版本与证据类型 | 已核对的结果及证据 | 当前结论 | 尚未满足的条件 |
| --- | --- | --- | --- | --- |
| A01 | 01：`873e67b`；02 自动创建产品版本 `16e0c04`，证据进入 `b099ab3`。受控、真实宿主、实际浏览器。 | 当前聊天双职责、错误身份拒绝、首次选择见 [01-current-session.md](01-current-session.md)、E1；实际编辑器自动创建一个新主聊天、独立挑战与诊断、自动完成原设计建议并浏览器返回保存重开至 revision 6，见 E6。 | 当前聊天、首次选择与自动创建路径 `pass`。 | 无该编号独立缺项；真实离线与宿主重开组合仍列 A02/A08，不由本项结论外推。 |
| A02 | 01：`873e67b`；02 路由/续期/候选优先级已进入当前集成。受控、真实宿主、正式服务、实际浏览器。 | 同一真实主聊天完成设计和组件零图片回流、保存重开，见 [01-real-design-return.json](01-real-design-return.json)、[01-real-editing-return.json](01-real-editing-return.json)、[01-saved-reopen.json](01-saved-reopen.json)。真实 busy 队列见 [02-desktop-queue-probe.json](02-desktop-queue-probe.json)、[02-desktop-observation.json](02-desktop-observation.json)。空闲原业务自动回合、原认证完成及浏览器采用见 [02-idle-native-turns.json](02-idle-native-turns.json)、[02-idle-business-result.json](02-idle-business-result.json)、[02-idle-browser-adopt-reopen.jpg](02-idle-browser-adopt-reopen.jpg)。 | 两类回流、忙时排队、空闲业务唤起 `pass`；真实离线组合 `unverified`。 | 真实离线提示、任务保留与恢复原请求的组合证据。诊断曾需纠正原代码转义，该纠正单独记录，不能描述为从未干预的诊断全链。 |
| A03 | 08：`3c01f64` 及后续集成。受控、真实分析、正式服务、真实图片级执行者。 | 三图系列、去重、逐图清单和完整确认见 [08-real-analysis-claims.json](08-real-analysis-claims.json)、E3；teal2/amber 冻结包、来源摘要、外部 revision 与工程版本及原确认见 [08-remaining-image-packages.json](08-remaining-image-packages.json)。两名 fresh owner 沿原 callback 获直接执行许可，见 [teal2](08-teal2-execution-grant.json)、[amber](08-amber-execution-grant.json)。 | 清单、确认和实际图片任务最小包交付 `pass`。 | 批次最终数量与缺件在 amber 实际审核结束后复核；不把领取许可等同实际图片调用。 |
| A04 | 03、08 当前集成。受控、真实图片级执行、原生图片工具时间。 | 同图顺序见 [03-teal-image-final-receipt.json](03-teal-image-final-receipt.json)。两图片级 workflow：teal2 06:52:26.780–07:00:49.205Z，amber 06:52:17.426Z 开始且本快照仍待审核，实际执行区间重叠；容量上限2见 [父级核对](09-teal2-parent-delivery-verification.json)。原生工具时间见 E8。 | 单图顺序、真实两图 workflow 重叠及受控调度 `pass`；真实工具并发未发生。 | amber 结束后核对完整结束区间和批次汇总；原生工具区间不重叠，不以账本预留区间证明工具并发。 |
| A05 | 03 direct；07：`13b2d45` 及当前集成。受控、三次已审核真实 direct。 | teal/C02、teal2/C01 direct 合格即停；teal/C01 质量失败到原1次上限保留缺件，见 [原单图核对](03-parent-receipt-verification.json)、[teal2交付](09-teal2-parent-delivery-verification.json)。alpha 最小包、唯一许可、全新执行者和原阶段上限见 [隔离协议](07-isolated-alpha-protocol.md)。amber 第四次真实 direct 已保存待审，见 E8。 | 已审核 direct 行为 `pass`；真实 alpha `unverified`；teal/C01 素材质量 `fail`，到限停止正确。 | amber 先完成实际审核；仅在原回退条件满足后进入 solid/alpha。若 direct 合格即停，真实 alpha 继续未验证，不能由受控隔离协议代替。 |
| A06 | 03、05、07、08 当前集成。受控、正式服务、真实 owner/图片、实际浏览器。 | teal 单写、原返回和缺件见 [03-parent-receipt-verification.json](03-parent-receipt-verification.json)；最新两成员质量终态、零新增调用核对和返回画布见 E7。teal2 原 PNG 2172×724 逐字节入旧版本、唯一回执和 owner 释放见 E9。未知/保存失败/质量失败规则见 [03软件证据](03-software-and-acceptance.md)、[恢复](05-history-recovery.md)。 | 单图单写、三次审核及浏览器终态 `pass`；amber 审核与真实 alpha 回流 `unverified`。 | amber 保存后的真实审核、原 owner 合法接续及短回执尚待完成；同次 alpha 原对象、PNG和原 owner 回流尚无真实样本。故障注入仍按受控证据标识。 |
| A07 | 04：`1ede3c0`，实际最终浏览器 revision 62。受控、正式服务、实际浏览器、已有正式 PNG。 | 两件合格素材与整屏 `revise` 同时可见；14条独立文字、17对象、原 PNG 保持；三次 no-op 不增层且保留 redo，见 [收尾](04-real-noop-closeout.json)、[重做](04-real-redo-after-closeout.jpg)。revision 60 正式保存重开见 [摘要](04-final-save-reopen.json)；revision 62 实际浏览器调层/撤销、保存、导出、返回与刷新重开、175份归档文件核对见 [最终浏览器导出](04-final-browser-export.json)。 | 04正式条件与本编号样本验收 `pass`；整屏质量需要调整。 | 局部装配不声明整屏定稿。专项新图的完整组合仍随相应前序验收推进。 |
| A08 | 02、05、09、10 当前集成；09 合并点 `fa39771`。受控、真实身份续期/零图片回流，部分实际浏览器。 | 唯一领取、竞争、迟到结果、恢复幂等与旧归属见 [02-coordinator-routing.md](02-coordinator-routing.md)、[05-history-recovery.md](05-history-recovery.md)、[10-history-protection.md](10-history-protection.md)。原绑定续期与请求保留见 [02-editing-renew5-complete.json](02-editing-renew5-complete.json)。实际原分析在升级后同 callback 完成见 [03-teal-analysis-real.json](03-teal-analysis-real.json)。用户切回实施聊天后，同一主聊天后台完成新的零图片组件请求，见 E5；不把切换时刻附近的前一设计回合作为在途跨切换证据。 | 受控恢复、真实原请求续期及视图关闭后的后台零图片执行 `pass`；宿主退出重开一次继续及真实 owner 恢复组合 `unverified`。 | 真实退出/重开 Codex 不能以服务冷重启代替。须观察中断提示、一次继续、真实 list_agents 原 owner 核对、同一 owner 接续及原预算。宿主重开若工具 pipe 变化，当前需主代理保存工程后在 4325 以新 pipe 重启普通 Node；没有自动发现 pipe 的结论。 |
| A09 | 01、04、10 当前集成；10八项结论随 `3b67bec` 合入。受控、正式服务、实际浏览器。 | 跨工程、冻结版本、批准与原认证保护见 [01](01-current-session.md)、[10逐项验收](10-history-protection.md)。人工编辑、撤销及原 PNG 保留见 A07；停止200、幂等200、未知拒绝409及重开唯一记录见 [正式服务](10-real-service-stop.json)。独立副本浏览器编辑、导出与重开见 E2；新主聊天与原历史执行权隔离见 E5。奖励 SHA 不变见 [宿主重开前保护](reward-protection-before-host-reopen.json)。 | 10八项正式验收与所列保护 `pass`；历史副本容量修复及公开回归 `pass`。 | 旧 owner 更换/迟到回流使用隔离公开行为测试，不冒称真实历史宿主链。原发现见 [规格审查](review-spec.md)、[规范审查](review-standards.md)，修复及公开回归见 [修复验证](review-fixes.md)，[规格复核](review-spec-recheck.md)与[规范复核](review-standards-recheck.md)均通过；真实宿主组合仍按A08单列。 |
| A10 | 01、03、04、09、10已闭合；产品 `13cf8b6`。实际浏览器与受控分别记录。 | 两工作区零图片入口、错误反馈和草稿见 [设计](01-real-design-advice.jpg)、[草稿](01-real-draft-restored.jpg)；装配、保存导出和重开见A07；首次选择/副本/后台采用/自动创建/原批次核对见E1/E2/E5/E6/E7。09浏览器草稿、备选、明确替换、原成果查看及返回原画布均通过；刷新重开与公开状态一致，见E10。 | 已有入口、制作、装配和09替换浏览器切片 `pass`；真实宿主恢复及合法透明回退组合 `unverified`。 | 原teal正式API提交与teal2浏览器制作证据分别保留。待宿主实际重开后一次原owner继续、amber审核及最终批次回执、合法真实alpha链。 |
| A11 | 当前集成，历史各服务记录对应当时实际代码。正式服务、保存核对、测试执行记录。 | 固定产品地址 `http://127.0.0.1:4325/`；当前PID40112加载产品 `13cf8b6`，见 [启动记录](../execution/service-20261107-160422.json)；主代理保存后升级，执行记录见 [实施状态](../execution-state.md)、[04-before-upgrade-saved.json](04-before-upgrade-saved.json)、[05-before-software-upgrade.json](05-before-software-upgrade.json)。各任务受控验证使用临时工程及临时端口，未另开产品地址。 | 截至本矩阵核对 `pass`。 | 后续每次升级仍须保存已打开工程、保留素材，在原地址由主代理维护；本结论不替未来升级预先验收。 |
| A12 | 集成 `b3587bd564f180846768bd4994d7aa8778bf6c09`；产品 `13cf8b6`。文档、证据与任务状态核对。 | 01/03/04/09/10按正式证据闭合；02/05/06/07/08仍开放。两轴最终复核均通过，见 [规格复核](review-spec-recheck.md)、[规范复核](review-standards-recheck.md)。原版本展示修复及真实保存重开、任务中心原成果查看见E10。用户文档入口见 [当前聊天](../../../docs/current-session.md)、[组件](../../../docs/component-generation.md)、[调度](../../../docs/component-batch-scheduling.md)、[装配](../../../docs/scene-assembly.md)、[替换](../../../docs/direction-replacement.md)。 | 当前快照整理 `pass`；06最终交付 `unverified`。 | 待真实宿主恢复、amber审核与批次收尾、合法真实alpha；取得后同步最终证据与文档，再按正式条件决定关闭。06不填写Resolution。 |
| A13 | 09正式七项验收闭合；产品 `13cf8b6`、展示修复 `7b07d42`。受控公开边界、实际浏览器、真实原调用与旧版本回流。 | 草稿及备选保留原方向、明确替换见 [备选](09-browser-alternative-preserves-original.jpg)、[提交](09-browser-replacement-submitted.jpg)。原工具06:57:06.199Z结束，06:58:35.936Z替换，06:58:39.134Z接收；原owner审核合格入旧版本，独立amber继续保存，见E8/E9。保存重开保留替换、原attempt/version/PNG、人工画布与独立amber候选；任务中心显示合格1、装配0、已保存原成果并可查看返回，见E10。direct/solid/alpha后续门禁、派发竞争及过期锁用受控公开测试验证，见 [任务09](../issues/09-direction-replacement.md)。 | 正式A13及任务09七项条件 `pass`。 | 无本编号独立缺项。真实工具等待期间替换和工具并发未发生；宿主重开与真实alpha仍分别由A08/A05验收，不由09闭合外推。 |

## 新增真实证据

E1 至 E5 由主代理采集，随 `a519c45` 合入；E6 至 E10已随当前集成核对。下列证据链接均相对本矩阵，保留原采集时间。只引用公开摘要，不复制凭据、完整私有信封或大块图片返回。

| 标识 | 文件与时间 | 实际覆盖 |
| --- | --- | --- |
| E1 | [02-first-selection-final-binding.json](02-first-selection-final-binding.json)（2026-11-07T06:15:15.741Z）、[02-first-selection-native-turns.json](02-first-selection-native-turns.json)（06:15:11.540Z）、[02-first-selection-binding-ready.jpg](02-first-selection-binding-ready.jpg) | 实际浏览器主动选择未绑定聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4`，原生打开精确挑战后原操作 ready，工程 revision 18。首次打开路径错误通过显式消息纠正，保留同一操作；不证明自动创建或未干预的首次挑战全链。 |
| E2 | [10-browser-copy-verified.json](10-browser-copy-verified.json)（2026-11-07T06:05:50.983Z） | 副本 revision 16 文字“独立副本文案·浏览器”、编辑/撤销/保存/导出/返回/刷新；7 个归档文件摘要有效，原素材未变，`originalRequestAuthorityInherited:false`。 |
| E3 | [08-real-batch-registration.json](08-real-batch-registration.json)（2026-11-07T06:08:01.122Z） | 正式三图批次 `232b0755-3ad2-484f-b7ec-8031fef4cd63` 登记 200；teal2 复用 teal/C02，三图四件原范围与完整确认保持，`dispatchGranted:false`。不证明并发或剩余图片实际开始。 |
| E4 | [reward-protection-after-routing.json](reward-protection-after-routing.json)（2026-11-07T06:11:33.186Z） | 原奖励工程 `82304035-e1f4-4d1d-9503-f25d275c85c3` revision 63、SHA-256 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c` 与接手基线相同。未打开或恢复。原暂停、未知请求和批准见 [reward-protection-baseline.json](reward-protection-baseline.json)。 |
| E5 | [05-native-view-switch.json](05-native-view-switch.json)、[05-background-native-turns.json](05-background-native-turns.json)（2026-11-07T06:24:45.374Z）、[05-background-zero-result.json](05-background-zero-result.json)（06:24:49.239Z） | 用户 06:19:01Z 确认打开验收聊天并切回实施聊天；其后原组件请求 `3c719a73-a4b0-4086-a9fd-080c7b4d65d6` 在同一主聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4` 于 06:22:57–06:24:08 自动完成，candidate `4027b314-84b6-48f2-8eec-a3786f718989`、revision 21。两职责同一主聊天，原历史执行权保持隔离；[05-background-adopt-verified.json](05-background-adopt-verified.json) 及 [05-browser-background-adopt-reopen.jpg](05-browser-background-adopt-reopen.jpg) 证明实际比较采用后保存刷新到 revision 22，样式、几何及原 PNG 保持，原历史执行权未继承。证明视图关闭后后台执行，不证明真实宿主退出重开或在途回合跨越切换时刻。 |
| E6 | [02-auto-created-advice-verification.json](02-auto-created-advice-verification.json)（2026-11-07T07:27:06.673Z）、[原生回合](02-auto-create-native-turns.json)、[重开](02-browser-auto-created-reopen.jpg) | 工程 `6d5f6f71-0849-4e86-bd90-c95203d23dec` 自动创建唯一主聊天 `01a1b4d8-a926-7bd3-a918-dedc84fca96a`，独立核验后原零图片设计建议实际completed/applied，浏览器查看、返回、保存刷新到revision6；一个原业务、一个批准创建、画布不变、图片新增0。 |
| E7 | [03-zero-call-browser-verification.json](03-zero-call-browser-verification.json)（2026-11-07T07:14:23.752Z）、[终态](03-browser-zero-call-final.jpg)、[原成员核对](03-browser-original-members-verified.jpg) | 原teal两成员分别显示质量失败/已保存，已用2次剩余0；原草稿核对同一原成员与原返回摘要并返回原画布，新增许可0。03九项条件已闭合。 |
| E8 | [teal2原生工具时间](teal2-runtime/native-tool-timing.json)、[amber原生工具时间](amber-runtime/native-tool-timing.json)、[amber待审](amber-runtime/09-saved-pending-review-summary.json) | amber工具06:56:17.439–06:56:45.951Z；teal2工具06:56:50.061–06:57:06.199Z，工具区间不重叠。两个图片级workflow区间重叠，时间见A04。amber原attempt `e58ae37ccde24cda94bd840a78119e7d` 已保全同次完整对象和原PNG、06:59:32.211Z接收，待原owner真实审核。 |
| E9 | [09-teal2-parent-delivery-verification.json](09-teal2-parent-delivery-verification.json)（2026-11-07T07:06:15.129Z）、[原返回接收](teal2-runtime/teal2-accept-return-01765435-b617-4c9b-b0da-956c8e58fe6d.response.json)、[图级完成](teal2-runtime/completion-summary.json) | 原attempt `86900a4868ca469f8f66cd9b73085f06` 工具返回后、accept-return前明确替换；同一原结果审核合格，2172×724原PNG逐字节入版本 `866bddd1-aa11-4bf8-b5ba-e55159d6076b`，owner释放、当前画布实例0、新方向不给预算。证明业务在途结果保全，不证明工具pending或工具并发。 |
| E10 | [最终公开状态](09-old-version-status-final.json)、[保存重开核对](09-status-fixed-reopen-verification.json)（2026-11-07T08:06:20Z）、[任务中心](09-browser-old-version-final.ax.txt)、[原版本面板](09-browser-old-version-result.ax.txt)及对应[截图一](09-browser-old-version-final.jpg)、[截图二](09-browser-old-version-result.jpg) | 产品13cf8b6、工程revision50：原方向成果已保存，合格1/1、装配0/1、下一步查看原成果，无继续或重复审核；进入组件面板查看原保存入口并返回。原PNG端点200且摘要不变；替换、新方向零预算、全部人工画布和独立amber原候选/owner/run保存重开后保持。09正式七项满足，两轴增量复核均通过。 |

## 必要未完成项

1. 真实Codex宿主退出重开与一次原owner继续：核对离线/中断提示、原请求保留、原owner、attempt、返回、锁、明确暂停及预算。普通产品服务重启不替代真实宿主重开；renew5只证明重开前原binding/session续期保持。
2. amber原direct候选实际审核、合法原owner接续、图级结束回执及最终批次汇总。当前真实图片累计4/7、已审核3件；两图片级workflow重叠，原生图片工具不重叠，最终调度结论按实际起止及批次回执核对。
3. 合法真实alpha尚未发生；仅在amber真实质量失败且符合原阶段条件时推进。direct合格即停，不为取得alpha证据制造失败或转移额度；未发生的真实隔离回退保持未验证。

上述结果取得后同步最终证据、版本和使用文档，再按正式条件关闭相应任务。当前02/05/06/07/08保持开放；09及两轴复核已经通过，不作为当前未完成项。
