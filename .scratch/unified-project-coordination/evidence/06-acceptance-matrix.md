# 工程主聊天专项验收矩阵

适用规格：[工程主聊天与分层执行规格](../spec.md)，任务：[06](../issues/06-acceptance-docs.md)。当前文档核对集成 `600c5cb9218a1ee9f3b1902ce9c851eb19663b2e`，包括恢复适配、终态历史展示及明确提交前拒绝的原ID接续；真实浏览器终态证据的产品版本为 `1fdbfe5`，当前运行版本与后续代码合入分别记录。01、03、04、05、08、09、10已按正式条件关闭；02真实离线提示、07真实alpha和06完整交付仍开放。原三图四件批次已结束，3/4合格；不把局部质量失败写成调度或恢复失败。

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

原三图四件真实调用4/7且四次均已审核：teal/C01失败到限，teal/C02、teal2/C01及amber/C01合格。amber原direct在宿主重开后由原owner审核交付、0新增调用，unused3保留不移用；原批次workflowEnded=true、allQualified=false、qualified3/4，缺teal/C01。见[最终批次核对](08-original-batch-final.json)。

独立violet/C01透明回退样本另经用户批准最多4次（direct1/solid1/alpha2），[提案](../samples/alpha-proposal/proposal.md)、[批准](../samples/alpha-proposal/approval.json)、[完整确认](../samples/alpha-proposal/confirmation-receipt.json)独立冻结。本快照处于分析阶段，尚无适用清单已应用或本样本实际图片调用证据；不将批准或分析视为真实alpha已发生。只有真实失败及合格中间图等原条件满足时才可回退，成功即停。上述数字是证据快照，不是新调用许可。

## A01 至 A13

| 编号 | 来源版本与证据类型 | 已核对的结果及证据 | 当前结论 | 尚未满足的条件 |
| --- | --- | --- | --- | --- |
| A01 | 01：`873e67b`；02 自动创建产品版本 `16e0c04`，证据进入 `b099ab3`。受控、真实宿主、实际浏览器。 | 当前聊天双职责、错误身份拒绝、首次选择见 [01-current-session.md](01-current-session.md)、E1；实际编辑器自动创建一个新主聊天、独立挑战与诊断、自动完成原设计建议并浏览器返回保存重开至 revision 6，见 E6。 | 当前聊天、首次选择与自动创建路径 `pass`。 | 无该编号独立缺项；真实离线提示仍列A02，宿主重开组合已列A08，不由本项结论外推。 |
| A02 | 01：`873e67b`；02 路由/续期/候选优先级已进入当前集成。受控、真实宿主、正式服务、实际浏览器。 | 同一真实主聊天完成设计和组件零图片回流、保存重开，见 [01-real-design-return.json](01-real-design-return.json)、[01-real-editing-return.json](01-real-editing-return.json)、[01-saved-reopen.json](01-saved-reopen.json)。真实 busy 队列见 [02-desktop-queue-probe.json](02-desktop-queue-probe.json)、[02-desktop-observation.json](02-desktop-observation.json)。空闲原业务自动回合、原认证完成及浏览器采用见 [02-idle-native-turns.json](02-idle-native-turns.json)、[02-idle-business-result.json](02-idle-business-result.json)、[02-idle-browser-adopt-reopen.jpg](02-idle-browser-adopt-reopen.jpg)。 | 两类回流、忙时排队、空闲业务唤起 `pass`；真实离线组合 `unverified`。 | 真实离线提示、任务保留与恢复原请求的组合证据。诊断曾需纠正原代码转义，该纠正单独记录，不能描述为从未干预的诊断全链。 |
| A03 | 08：原软件与当前集成。受控、真实分析、正式服务、真实图片级owner。 | 系列、排序、复用与逐图完整确认见 [分析](08-real-analysis-claims.json)、E3；最小本图任务包、源摘要、revision及原确认引用见 [任务包](08-remaining-image-packages.json)。最终原任务/owner/run/attempt/批准与数量由父级只读核对，见E12。 | 正式清单、确认、本图资料及映射 `pass`。 | 无本编号独立缺项。图片质量与整屏结果仍分别记录。 |
| A04 | 03、08原软件及当前集成。受控、真实图级执行、原生图片工具时间。 | 同图原队列顺序见 [teal回执](03-teal-image-final-receipt.json)；同系列实际依赖与批次最终区间见E12。teal2为06:52:26.780–07:00:49.205Z，amber为06:52:17.426–09:09:37.363Z，实际重叠且最多2。原生图片工具不重叠、间隔4110ms，见E8。共享容量/第三项/跨图幂等由公开受控回归验证。 | 正式图级顺序、实际重叠及容量调度 `pass`；未发生后端图片工具并行。 | 无本编号独立缺项；图级任务区间不外推为图片工具同时运行。 |
| A05 | 03 direct；07隔离协议及当前集成。受控、四次真实direct审核。 | 原四次direct均真实审核；teal/C01失败到限，其余3件合格即停，amber原owner恢复后审核且没有新调用，见E11/E12。alpha最小包、唯一许可、fresh执行者与原阶段上限见 [隔离协议](07-isolated-alpha-protocol.md)。独立violet范围另行批准冻结。 | 原样本direct和到限停止 `pass`；真实alpha `unverified`；teal/C01素材质量 `fail`。 | 原amber direct已合格，回退未触发。独立violet仅在真实合法条件满足时补真实alpha隔离、原参数、许可、保存、审核与回流；不能制造失败。 |
| A06 | 03、05、07、08原软件及当前集成。受控、正式服务、真实owner/图片、实际浏览器。 | 原单图单写、同次完整原对象/PNG及缺件见 [teal核对](03-parent-receipt-verification.json)、E7/E9；amber同一原owner官方恢复后审核原候选、解除对应unknown、原PNG字节入版本、完成回写及释放见E11，父级摘要数量见E12。故障注入验证未知、保存失败和质量失败分别处理。 | 原四次真实direct回流、单写、审核与短回执 `pass`；真实alpha回流 `unverified`。 | 真实alpha工具链尚未发生；受控故障证据不外推为每类故障均实际发生。 |
| A07 | 04：`1ede3c0`，实际最终浏览器 revision 62。受控、正式服务、实际浏览器、已有正式 PNG。 | 两件合格素材与整屏 `revise` 同时可见；14条独立文字、17对象、原 PNG 保持；三次 no-op 不增层且保留 redo，见 [收尾](04-real-noop-closeout.json)、[重做](04-real-redo-after-closeout.jpg)。revision 60 正式保存重开见 [摘要](04-final-save-reopen.json)；revision 62 实际浏览器调层/撤销、保存、导出、返回与刷新重开、175份归档文件核对见 [最终浏览器导出](04-final-browser-export.json)。 | 04正式条件与本编号样本验收 `pass`；整屏质量需要调整。 | 局部装配不声明整屏定稿。专项新图的完整组合仍随相应前序验收推进。 |
| A08 | 02、05、09、10原软件与当前恢复适配。受控、真实宿主重开、原child执行、实际浏览器。 | 视图关闭后后台零图片执行见E5；用户真实重开、连接变更、旧进程退出、原请求/attempt/owner/run/批准/PNG及画布保全见E11。一次原挑战只授权一次，通用send明确拒绝后核对同child并沿原canonical协作通道接续；同owner官方resume、原候选审核、0新增调用、原completed及owner释放见E11/E12。暂停、迟到、唯一授权和未知不重发由公开受控回归覆盖。 | 正式05恢复条件及本编号 `pass`。 | 观察器到期offlineObserved=false，不证明离线窗口。该限制不抹去独立真实重开证据；02的真实离线提示仍按A02单列。 |
| A09 | 01、04、10 当前集成；10八项结论随 `3b67bec` 合入。受控、正式服务、实际浏览器。 | 跨工程、冻结版本、批准与原认证保护见 [01](01-current-session.md)、[10逐项验收](10-history-protection.md)。人工编辑、撤销及原 PNG 保留见 A07；停止200、幂等200、未知拒绝409及重开唯一记录见 [正式服务](10-real-service-stop.json)。独立副本浏览器编辑、导出与重开见 E2；新主聊天与原历史执行权隔离见 E5。奖励 SHA 不变见 [宿主重开前保护](reward-protection-before-host-reopen.json)。 | 10八项正式验收与所列保护 `pass`；历史副本容量修复及公开回归 `pass`。 | 旧 owner 更换/迟到回流使用隔离公开行为测试，不冒称真实历史宿主链。原发现见 [规格审查](review-spec.md)、[规范审查](review-standards.md)，修复及公开回归见 [修复验证](review-fixes.md)，[规格复核](review-spec-recheck.md)与[规范复核](review-standards-recheck.md)均通过；真实宿主组合仍按A08单列。 |
| A10 | 01、03、04、05、08、09、10已闭合；终态实际浏览器版本 `1fdbfe5`。实际浏览器与受控分别记录。 | 原两工作区入口、错误/草稿、装配与导出见A07及E1/E2/E5/E6/E7/E10。恢复后浏览器显示原成果已保存、图片1/1且装配1/1、文字2/2、整屏待审；历史核对提示可展开，默认终态无继续按钮，可返回原画布并保存，见E11/E12。 | 原制作/装配/替换/恢复浏览器切片 `pass`；完整新增alpha组合 `unverified`。 | 02离线提示尚缺适用真实证据；07独立样本真实alpha尚未发生。 |
| A11 | 当前集成，历史各服务记录对应当时实际代码。正式服务、保存核对、测试执行记录。 | 固定产品地址 `http://127.0.0.1:4325/`；当前终态浏览器验收服务PID51180加载产品 `1fdbfe5`，见 [启动记录](../execution/service-20261107-172332.json)；主代理保存后升级，执行记录见 [实施状态](../execution-state.md)、[04-before-upgrade-saved.json](04-before-upgrade-saved.json)、[05-before-software-upgrade.json](05-before-software-upgrade.json)。各任务受控验证使用临时工程及临时端口，未另开产品地址。 | 截至本矩阵核对 `pass`。 | 后续每次升级仍须保存已打开工程、保留素材，在原地址由主代理维护；本结论不替未来升级预先验收。 |
| A12 | 当前文档基线 `600c5cb9218a1ee9f3b1902ce9c851eb19663b2e`。文档、任务与证据核对。 | 01/03/04/05/08/09/10按正式条件闭合，02/06/07开放。原批次结束3/4、4次真实调用、unused3不移用；图级重叠与工具不重叠、观察器offline=false、实际原owner恢复及审批范围核对分别记录。产品恢复适配及可信提交前拒绝原ID接续同步到 [接入文档](../../../docs/current-session.md)与 [ADR-0008](../../../docs/adr/0008-current-chat-coordination.md)。 | 当前证据同步 `pass`；06最终交付 `unverified`。 | 取得02真实离线提示、07合法真实alpha及相应最终组合证据后，同步最终文档并按正式条件关闭。 |
| A13 | 09正式七项验收闭合；产品 `13cf8b6`、展示修复 `7b07d42`。受控公开边界、实际浏览器、真实原调用与旧版本回流。 | 草稿及备选保留原方向、明确替换见 [备选](09-browser-alternative-preserves-original.jpg)、[提交](09-browser-replacement-submitted.jpg)。原工具06:57:06.199Z结束，06:58:35.936Z替换，06:58:39.134Z接收；原owner审核合格入旧版本，独立amber继续保存，见E8/E9。保存重开保留替换、原attempt/version/PNG、人工画布与独立amber候选；任务中心显示合格1、装配0、已保存原成果并可查看返回，见E10。direct/solid/alpha后续门禁、派发竞争及过期锁用受控公开测试验证，见 [任务09](../issues/09-direction-replacement.md)。 | 正式A13及任务09七项条件 `pass`。 | 无本编号独立缺项。真实工具等待期间替换和工具并发未发生；宿主重开与真实alpha分别见A08/A05，不由09闭合外推。 |

## 新增真实证据

E1 至 E5 由主代理采集，随 `a519c45` 合入；E6至E12按各自来源提交及实际证据核对。下列证据链接均相对本矩阵，保留原采集时间。只引用公开摘要，不复制凭据、完整私有信封或大块图片返回。

| 标识 | 文件与时间 | 实际覆盖 |
| --- | --- | --- |
| E1 | [02-first-selection-final-binding.json](02-first-selection-final-binding.json)（2026-11-07T06:15:15.741Z）、[02-first-selection-native-turns.json](02-first-selection-native-turns.json)（06:15:11.540Z）、[02-first-selection-binding-ready.jpg](02-first-selection-binding-ready.jpg) | 实际浏览器主动选择未绑定聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4`，原生打开精确挑战后原操作 ready，工程 revision 18。首次打开路径错误通过显式消息纠正，保留同一操作；不证明自动创建或未干预的首次挑战全链。 |
| E2 | [10-browser-copy-verified.json](10-browser-copy-verified.json)（2026-11-07T06:05:50.983Z） | 副本 revision 16 文字“独立副本文案·浏览器”、编辑/撤销/保存/导出/返回/刷新；7 个归档文件摘要有效，原素材未变，`originalRequestAuthorityInherited:false`。 |
| E3 | [08-real-batch-registration.json](08-real-batch-registration.json)（2026-11-07T06:08:01.122Z） | 正式三图批次 `232b0755-3ad2-484f-b7ec-8031fef4cd63` 登记 200；teal2 复用 teal/C02，三图四件原范围与完整确认保持，`dispatchGranted:false`。不证明并发或剩余图片实际开始。 |
| E4 | [reward-protection-after-routing.json](reward-protection-after-routing.json)（2026-11-07T06:11:33.186Z） | 原奖励工程 `82304035-e1f4-4d1d-9503-f25d275c85c3` revision 63、SHA-256 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c` 与接手基线相同。未打开或恢复。原暂停、未知请求和批准见 [reward-protection-baseline.json](reward-protection-baseline.json)。 |
| E5 | [05-native-view-switch.json](05-native-view-switch.json)、[05-background-native-turns.json](05-background-native-turns.json)（2026-11-07T06:24:45.374Z）、[05-background-zero-result.json](05-background-zero-result.json)（06:24:49.239Z） | 用户 06:19:01Z 确认打开验收聊天并切回实施聊天；其后原组件请求 `3c719a73-a4b0-4086-a9fd-080c7b4d65d6` 在同一主聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4` 于 06:22:57–06:24:08 自动完成，candidate `4027b314-84b6-48f2-8eec-a3786f718989`、revision 21。两职责同一主聊天，原历史执行权保持隔离；[05-background-adopt-verified.json](05-background-adopt-verified.json) 及 [05-browser-background-adopt-reopen.jpg](05-browser-background-adopt-reopen.jpg) 证明实际比较采用后保存刷新到 revision 22，样式、几何及原 PNG 保持，原历史执行权未继承。证明视图关闭后后台执行，不证明真实宿主退出重开或在途回合跨越切换时刻。 |
| E6 | [02-auto-created-advice-verification.json](02-auto-created-advice-verification.json)（2026-11-07T07:27:06.673Z）、[原生回合](02-auto-create-native-turns.json)、[重开](02-browser-auto-created-reopen.jpg) | 工程 `6d5f6f71-0849-4e86-bd90-c95203d23dec` 自动创建唯一主聊天 `01a1b4d8-a926-7bd3-a918-dedc84fca96a`，独立核验后原零图片设计建议实际completed/applied，浏览器查看、返回、保存刷新到revision6；一个原业务、一个批准创建、画布不变、图片新增0。 |
| E7 | [03-zero-call-browser-verification.json](03-zero-call-browser-verification.json)（2026-11-07T07:14:23.752Z）、[终态](03-browser-zero-call-final.jpg)、[原成员核对](03-browser-original-members-verified.jpg) | 原teal两成员分别显示质量失败/已保存，已用2次剩余0；原草稿核对同一原成员与原返回摘要并返回原画布，新增许可0。03九项条件已闭合。 |
| E8 | [teal2原生工具时间](teal2-runtime/native-tool-timing.json)、[amber原生工具时间](amber-runtime/native-tool-timing.json)、[amber原接收](amber-runtime/09-saved-pending-review-summary.json) | amber工具06:56:17.439–06:56:45.951Z；teal2工具06:56:50.061–06:57:06.199Z，工具区间不重叠。两个图片级workflow区间重叠，时间见A04。amber原attempt `e58ae37ccde24cda94bd840a78119e7d` 已保全同次完整对象和原PNG、06:59:32.211Z接收，原owner后续审核与结束见E11。 |
| E9 | [09-teal2-parent-delivery-verification.json](09-teal2-parent-delivery-verification.json)（2026-11-07T07:06:15.129Z）、[原返回接收](teal2-runtime/teal2-accept-return-01765435-b617-4c9b-b0da-956c8e58fe6d.response.json)、[图级完成](teal2-runtime/completion-summary.json) | 原attempt `86900a4868ca469f8f66cd9b73085f06` 工具返回后、accept-return前明确替换；同一原结果审核合格，2172×724原PNG逐字节入版本 `866bddd1-aa11-4bf8-b5ba-e55159d6076b`，owner释放、当前画布实例0、新方向不给预算。证明业务在途结果保全，不证明工具pending或工具并发。 |
| E10 | [最终公开状态](09-old-version-status-final.json)、[保存重开核对](09-status-fixed-reopen-verification.json)（2026-11-07T08:06:20Z）、[任务中心](09-browser-old-version-final.ax.txt)、[原版本面板](09-browser-old-version-result.ax.txt)及对应[截图一](09-browser-old-version-final.jpg)、[截图二](09-browser-old-version-result.jpg) | 产品13cf8b6、工程revision50：原方向成果已保存，合格1/1、装配0/1、下一步查看原成果，无继续或重复审核；进入组件面板查看原保存入口并返回。原PNG端点200且摘要不变；替换、新方向零预算、全部人工画布和独立amber原候选/owner/run保存重开后保持。09正式七项满足，两轴增量复核均通过。 |
| E11 | [真实重开保全](05-real-host-reopen-preservation.json)、[一次授权](05-real-owner-native-issued.json)、[通用send明确拒绝](05-real-owner-send-rejected.json)、[原child最终completed](05-original-owner-native-final.json)、[原图级最终回执](amber-runtime/16-image-closeout.json)、[浏览器终态](05-browser-resumed-final-task-center.ax.txt)、[可展开历史](05-browser-resumed-final-history.ax.txt)、[返回画布](05-browser-resumed-final-canvas.jpg) | 同一原canonical、native child、owner/run和attempt在真实宿主重开后恢复；官方resume一次HTTP200/generation2，原深浅底审核通过、commit与completed完成、owner释放。新调用0，原PNG1295×1214字节保持。原生最终回合completed；明确拒绝及审批范围核对为真实中间记录，不包装成未受干预自动链。observer先到期offlineObserved=false。 |
| E12 | [原批次最终核对](08-original-batch-final.json)（2026-11-07T09:30:14.569Z） | 工程revision57、原批次工作流结束、3/4合格、缺teal/C01且原预算用尽；真实调用4/7、amber合格即停余3不移用。父级独立核对原任务/owner/run/attempt/批准及3个合格PNG摘要。两图实际任务区间重叠，工具无重叠gap4110ms；原奖励SHA不变、teal2当前画布0实例，整屏状态独立待审。 |

## 必要未完成项

1. 02真实离线提示、原请求和草稿保留的适用API/实际浏览器证据。旧路由第51行没有可核对真实离线响应；原JSON仅证明在线忙碌，断连回归为受控管道。实际宿主重开与原owner恢复已经通过，观察器offlineObserved=false保持原范围。
2. 07真实alpha尚未发生。原amber direct合格即停，未用3次不转移；独立violet最多4次新额度另行批准，按冻结原路线及停止条件执行，不制造失败。真实工具、fresh隔离、参数、许可、同次原返回、审核与回流需逐项补证。
3. 02/07补证后的06完整组合及最终文档同步。本快照不关闭06；原05恢复、08批次调度和09方向替换已按正式条件完成。
