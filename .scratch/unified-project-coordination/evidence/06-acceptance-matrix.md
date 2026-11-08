# 工程主聊天专项验收矩阵

适用规格：[工程主聊天与分层执行规格](../spec.md)，任务：[06](../issues/06-acceptance-docs.md)。文档核对集成`22e95b4410ee8d19d3315e85b243de38c19ae700`。02真实不可用连接及Chrome恢复、保存重开补证完成，01/02/03/04/05/08/09/10共8项completed，06/07开放。实际Chrome后端`83c54f1`、前端`cf94848`，产品地址4325；原A01至A13要求不变。后继真实新增3/3已耗尽、透明合格0，终态收尾及合格补缺链仍待完成。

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

独立violet/C01已真实direct合格，调用1/4后成功即停，solid0、alpha0，余3不移用；原PNG、完整返回与两条普通文字保存，图级owner释放。原[提案及批准](../samples/alpha-proposal/approval.json)与[澄清后完整确认](../samples/alpha-proposal/runtime-list-v2/confirmation-receipt.json)独立保留。调用边界参数审计文件缺失为`verification_incomplete`；整屏待审，页级收尾资料预检失败，见E13。其direct合格不证明真实alpha已发生。

用户于2026-11-07T10:06:54.696Z另行批准teal/C01已审失败件的独立后继功能和新增最多3次：direct0、solid1、alpha2；原1/1与新增3的谱系上限4，见[提案v1](../samples/alpha-successor/proposal.md)、[批准](../samples/alpha-successor/approval.json)。前驱契约、任务、attempt、审核、返回、owner/run、旧预算和receipt只读保留，后继采用独立批准/epoch/契约/预算与明确补缺关联。后继已实际调用solid1及alpha2，共3/3，谱系达到原1+新增3的4次上限；solid为合格中间图，两次alpha由不同fresh none执行者完成并均真实审核失败，透明成品0、C01仍缺。终态收尾尚待门禁修复后沿原请求完成。公开字节与预算核对见E16；完整运行审计SHA为`39af324b4ae00800804f5ad04ba3146203dac85239c9d308281afa5df8b5e59a`，原对象和PNG本地保留，不使用原样本或violet余量。

## A01 至 A13

| 编号 | 来源版本与证据类型 | 已核对的结果及证据 | 当前结论 | 尚未满足的条件 |
| --- | --- | --- | --- | --- |
| A01 | 01：`873e67b`；02 自动创建产品版本 `16e0c04`，证据进入 `b099ab3`。受控、真实宿主、实际浏览器。 | 当前聊天双职责、错误身份拒绝、首次选择见 [01-current-session.md](01-current-session.md)、E1；实际编辑器自动创建一个新主聊天、独立挑战与诊断、自动完成原设计建议并浏览器返回保存重开至 revision 6，见 E6。 | 当前聊天、首次选择与自动创建路径 `pass`。 | 无该编号独立缺项；离线恢复已列A02，宿主重开组合已列A08，不由本项结论外推。 |
| A02 | 原01/02零图片回流、真实队列/首次准备；第二次真实宿主重开、旧真实连接正式API及REA实际Chrome。 | 同一主聊天两类回流及保存见[设计](01-real-design-return.json)、[组件](01-real-editing-return.json)、[保存](01-saved-reopen.json)；忙时[排队](02-desktop-observation.json)、空闲[业务](02-idle-business-result.json)和[采用重开](02-idle-browser-adopt-reopen.jpg)保留。E15/E17补齐真实不可用提示、原completed请求只读核对、同一草稿恢复、原选择/文字保持、返回、明确保存成功及全新Chrome会话重开。 | 任务02七项及本编号所列路径`pass`。 | 无本编号独立缺项。21/11个实际动作分别另含起始步骤；events捕获不完整，不宣称网络全量。 |
| A03 | 08：原软件与当前集成。受控、真实分析、正式服务、真实图片级owner。 | 系列、排序、复用与逐图完整确认见 [分析](08-real-analysis-claims.json)、E3；最小本图任务包、源摘要、revision及原确认引用见 [任务包](08-remaining-image-packages.json)。最终原任务/owner/run/attempt/批准与数量由父级只读核对，见E12。 | 正式清单、确认、本图资料及映射 `pass`。 | 无本编号独立缺项。图片质量与整屏结果仍分别记录。 |
| A04 | 03、08原软件及当前集成。受控、真实图级执行、原生图片工具时间。 | 同图原队列顺序见 [teal回执](03-teal-image-final-receipt.json)；同系列实际依赖与批次最终区间见E12。teal2为06:52:26.780–07:00:49.205Z，amber为06:52:17.426–09:09:37.363Z，实际重叠且最多2。原生图片工具不重叠、间隔4110ms，见E8。共享容量/第三项/跨图幂等由公开受控回归验证。 | 正式图级顺序、实际重叠及容量调度 `pass`；未发生后端图片工具并行。 | 无本编号独立缺项；图级任务区间不外推为图片工具同时运行。 |
| A05 | 原direct/停止与07协议；violet真实direct；独立后继实际solid/alpha及受控修复。 | 原四次direct见E11/E12，violet合格后1/4停止见E13。后继solid合格中间图后，两次alpha各由全新fresh none执行者按唯一许可和冻结参数调用；实际原返回、PNG及深浅底审核均保留，3/3耗尽、两次alpha质量失败，见E16。 | direct成功即停及真实alpha隔离/参数/保存审核范围`pass`；透明质量`fail`；violet边界参数仍`verification_incomplete`。 | 预算耗尽后的纯收尾被fresh门禁409阻塞，待修复及原owner终态证据；合格透明补缺链未取得。进一步图片调用须新的范围/预算决定。 |
| A06 | 原03/05/08单写回流、violet交付；后继实际返回审核与公开保全。 | 原单写、同次原对象/PNG及缺件见[原teal](03-parent-receipt-verification.json)、E7/E9/E11/E12。violet回流见E13。后继独立owner/run、原材料只读、3次同次返回和实际审核保留，17项文件字节摘要与原材料核对见E16；后继受控准备/暂停修复见E14。 | 原direct回流及后继实际保存/驳回范围`pass`；后继透明质量`fail`，合格补缺回流`unverified`；violet参数审计不完整。 | 原后继失败终态、owner释放及0新增调用仍待核对。任务07明文的合格独立版本、补缺关联、装配、保存导出重开尚缺；不改写旧receipt或质量结论。 |
| A07 | 04：`1ede3c0`，实际最终浏览器 revision 62。受控、正式服务、实际浏览器、已有正式 PNG。 | 两件合格素材与整屏 `revise` 同时可见；14条独立文字、17对象、原 PNG 保持；三次 no-op 不增层且保留 redo，见 [收尾](04-real-noop-closeout.json)、[重做](04-real-redo-after-closeout.jpg)。revision 60 正式保存重开见 [摘要](04-final-save-reopen.json)；revision 62 实际浏览器调层/撤销、保存、导出、返回与刷新重开、175份归档文件核对见 [最终浏览器导出](04-final-browser-export.json)。 | 04正式条件与本编号样本验收 `pass`；整屏质量需要调整。 | 局部装配不声明整屏定稿。violet新素材及两文字虽保存，整屏仍待审且页级资料预检失败，见E13；新增后继暂停装配已有受控修复验证，合格补缺及实际组合仍待取证。 |
| A08 | 原05/09/10恢复；第二次真实重开及Chrome；后继准备/暂停受控修复。 | 原视图关闭、真实重开、一次原owner授权、原候选审核及0新增调用见E5/E11/E12；第二次磁盘保全及真实不可用连接恢复见E15/E17。后继同身份准备冷恢复、暂停迟到入库/延后装配原发现已修复复核，见E14。 | 05原正式恢复及02连接恢复`pass`；后继准备/暂停受控保护`pass`。 | 原观察器offlineObserved=false仍保留，第二次保全是磁盘比对。后继终态收尾待修复；合格后继暂停装配及保存重开实际组合仍缺。 |
| A09 | 01、04、10 当前集成；10八项结论随 `3b67bec` 合入。受控、正式服务、实际浏览器。 | 跨工程、冻结版本、批准与原认证保护见 [01](01-current-session.md)、[10逐项验收](10-history-protection.md)。人工编辑、撤销及原 PNG 保留见 A07；停止200、幂等200、未知拒绝409及重开唯一记录见 [正式服务](10-real-service-stop.json)。独立副本浏览器编辑、导出与重开见 E2；新主聊天与原历史执行权隔离见 E5。奖励 SHA 不变见 [宿主重开前保护](reward-protection-before-host-reopen.json)。 | 10八项正式验收与所列保护 `pass`；历史副本容量修复及公开回归 `pass`。 | 旧 owner 更换/迟到回流使用隔离公开行为测试，不冒称真实历史宿主链。原发现见 [规格审查](review-spec.md)、[规范审查](review-standards.md)，修复及公开回归见 [修复验证](review-fixes.md)，[规格复核](review-spec-recheck.md)与[规范复核](review-standards-recheck.md)均通过；真实宿主组合仍按A08单列。 |
| A10 | 原01/02/03/04/05/08/09/10切片；violet原界面；REA实际Chrome连接/草稿恢复。 | 既有入口、反馈、装配及返回见A07与E1/E2/E5/E6/E7/E10/E11/E12；violet合格及两文字、整屏待审见[任务状态](07-violet-browser-task-state.ax.txt)、[交付记录](07-violet-browser-delivered.ax.txt)、[画布](07-violet-browser-saved-canvas.jpg)。E17补齐实际Chrome不可用提示、原输入恢复、返回保存和重开。 | 02及原切片浏览器范围`pass`；07透明合格补缺与终态组合`unverified`。 | 已完成浏览器链不外推透明成品。07仍需原owner终态及合法合格补缺回流；原内置浏览器、REA真实Chrome及受控DOM分开记录。 |
| A11 | 本快照服务记录、工程保存核对及受控验证。 | 产品地址保持`http://127.0.0.1:4325/`。[启动记录](../execution/service-20261108-151605.json)记PID16548、后端`83c54f1`；E17实际Chrome前端为`cf94848`。升级前revision70已保存并与磁盘一致。独立测试临时工程/端口不作为产品服务。 | 本快照范围`pass`。 | 运行版本与集成版本分别记录；后续升级由root保存工程后维护，终态门禁修复未预先验收。 |
| A12 | 文档基线`22e95b4`；正式范围、批准、任务状态与公开证据。 | 保持原10项任务和A01至A13门槛。01/02/03/04/05/08/09/10共8项completed，06/07开放。原三图4/7且3/4、violet1/4且参数审计不完整、后继3/3且透明合格0分别记录。02完整浏览器补证见E17，后继实际保全见E16。 | 当前快照范围同步`pass`；06最终交付`unverified`。 | 07终态收尾、合格补缺链及06最终组合仍缺。当前终身后继门禁较规格“仅一个活跃”更严；下一批准累计和历史核验范围待决定，本轮不扩额或放开调用。 |
| A13 | 09正式七项验收闭合；产品 `13cf8b6`、展示修复 `7b07d42`。受控公开边界、实际浏览器、真实原调用与旧版本回流。 | 草稿及备选保留原方向、明确替换见 [备选](09-browser-alternative-preserves-original.jpg)、[提交](09-browser-replacement-submitted.jpg)。原工具06:57:06.199Z结束，06:58:35.936Z替换，06:58:39.134Z接收；原owner审核合格入旧版本，独立amber继续保存，见E8/E9。保存重开保留替换、原attempt/version/PNG、人工画布与独立amber候选；任务中心显示合格1、装配0、已保存原成果并可查看返回，见E10。direct/solid/alpha后续门禁、派发竞争及过期锁用受控公开测试验证，见 [任务09](../issues/09-direction-replacement.md)。 | 正式A13及任务09七项条件 `pass`。 | 无本编号独立缺项。真实工具等待期间替换和工具并发未发生；宿主重开与真实alpha分别见A08/A05，不由09闭合外推。 |

## 新增真实证据

E1 至 E5 由主代理采集，随 `a519c45` 合入；E6至E17按各自来源提交及实际证据核对。下列证据链接均相对本矩阵，保留原采集时间。只引用公开摘要，不复制凭据、完整私有信封或大块图片返回。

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
| E13 | [violet父级核对](07-violet-parent-closeout.json)、[原图级回执](violet-runtime/production-final-receipt.json)、[实际交付界面](07-violet-browser-delivered.ax.txt) | direct真实合格、调用1/4、solid0/alpha0、余3不移用；原PNG1254×1254、完整返回及两文字保存、owner释放。缺少独立actual-imagegen-parameters-v1边界文件，保持verification_incomplete；布局awaiting_layout_review、coverage partial，页级收尾请求资料预检失败。 |
| E14 | [后继提案v1](../samples/alpha-successor/proposal.md)、[原生批准](../samples/alpha-successor/approval.json)、[初始99项受控验证](07-fallback-successor-software.md)、[规格最终复核](review-successor-spec-final.md)、[标准最终复核](review-successor-standards-final.md) | 独立新增3次（direct0/solid1/alpha2），前驱1/1与新增3谱系4；原材料和旧receipt保留。准备中断同身份冷恢复及暂停迟到自动入画布原发现已修复，最终限定增量两轴均0项；公开故障夹具证明确定性保护，不替代真实合格后继交付。 |
| E15 | [第二次真实重开保全](02-second-reopen-preservation.json)、[退出前保存](02-before-real-stale-reopen-saved.json)、[旧真实连接正式API](02-real-old-connection-unreachable-api.json)、[原地址启动](../execution/service-stale-20261107-182658.json) | 用户确认真实重开，旧pipe字节与私有冻结匹配、新pipe摘要变化；revision70保存与磁盘匹配。原服务未在后按4325加载旧真实连接，availability不可达、preflight不就绪。保全只证明磁盘事实；后续实际Chrome失败反馈与恢复见E17，不把此前queued/open当页面操作。 |
| E16 | [后继批准](07-successor-approve.json)、[原图级执行权](07-successor-image-execution-grant.json)、[终态前原材料及字节核对](07-successor-before-terminal-preservation.json) | 独立task/request/image/owner/run实际执行solid1+alpha2，3/3、透明合格0、C01缺件；原材料、旧批准及原合格PNG不变，原奖励SHA不变。公开摘要锁定运行审计SHA39af324…e59a及17项实参/完整返回/原PNG/审核/短回执字节。两次fresh none隔离及深浅底审核失败的原记录保留本地，终态尚running/owner held/workflowEnded=false；不预报完成。 |
| E17 | [真实浏览器汇总](02-real-browser-final.md)、[不可用流程](02-rea-offline-fixed-flow.json)、[恢复前磁盘核对](02-before-current-connection-restore-20261108.json)、[当前连接恢复](02-rea-reconnected-final-flow.json)及[画布](02-rea-reconnected-final-flow.png)、[全新Chrome重开](02-rea-saved-reopen-final.json)及[画布](02-rea-saved-reopen-final.png)、[聊天展示两轴复核](review-chat-state-final.md) | REA实际Chrome/4325，后端83c54f1、前端cf94848。21个恢复动作及11个重开动作各另含scenario_start，全部completed；原completed Suite只读GET、原草稿79c5…恢复原输入、原选择与文字保持、返回保存成功、新profile重开通过；新增图片0。两份最终记录events不完整，不声明网络全量；原内置浏览器与真实宿主事件独立保留。 |

## 当前未完成条件

1. 后继新增3/3与谱系4已耗尽，完成fresh终态门禁修复及复核后，由原owner沿原callback纯收尾；核对真实终态、owner释放、原返回与PNG、预算和0新增调用。
2. 任务07的合格透明后继独立版本、明确补缺关联、普通文字装配、保存导出及重开尚无实际正向证据；质量失败保持fail，合格回流保持unverified，不能因额度耗尽降低要求。
3. 规格仅限制一个活跃后继，现实现另有已存在批准的终身门禁，范围较严。当前批准只有新增3和谱系4；下一批准累计额度及前驱历史核验需要独立范围决定，见[范围审查](review-successor-terminal-history-scope.md)。[合格中间图独立透明续作提案v1](../samples/alpha-intermediate/proposal.md)建议新增alpha最多2次、累计谱系6，目前未批准、未派发；未经批准不放开门禁、不新建或重置图片任务、不移用其他余量。
4. violet参数审计缺失保持verification_incomplete；部分成员布局待审及页级资料预检失败独立保留，不把单件合格当整屏通过。
5. 02已按正式条件闭合；01/02/03/04/05/08/09/10共8项completed，06/07开放。06待上述缺项及最终组合、领域/使用文档与证据一致性完成后再收束。
