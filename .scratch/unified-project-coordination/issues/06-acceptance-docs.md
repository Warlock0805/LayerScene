# 06：专项完整流程验收与使用文档

Status: ready-for-agent

**Resolution:** completed

规格：[工程主聊天与分层执行规格](../spec.md)。统一实施规则与任务关系见[实施索引](../ticket-plan.md)。

**What to build:** 在最终整合代码与隔离专项工程上，完成统一主聊天入口、单图与多图制作、透明回退、已批准独立后继、合格solid独立透明续作及其已批准单次范围、装配、方向替换及中断恢复的完整流程验收，并交付与真实能力一致的使用文档及证据。前序任务各自完成必要验证，本任务核对流程组合和最终覆盖。

**Blocked by:** [04：合格组件与文字的界面装配](04-workspaces-delivery.md)、[05：离开视图继续与中断后恢复](05-history-recovery.md)、[09：方向替换与旧版本在途结果保全](09-direction-replacement.md)、[10：历史工程接续与执行权保护](10-historical-project-continuation.md)

**验收覆盖：** A01 至 A13

当前任务已完成：A01至A13适用证据及当前完整组合已核对；本次单次续作满足原正向交付义务。下文“独立透明续作的组合验收”保留上期执行期结果，其未产生合格PNG的历史事实不改；当前对应义务由最新单次范围及文末映射满足。整屏revise与素材合格分别展示。

## 验收

- [x] 为规格 A01 至 A13 建立逐项证据矩阵，记录最终代码版本、样本、检查结果及证据位置；受控测试、真实宿主、实际浏览器和真实图片工具证据分别标明。
- [x] 一个工程主聊天完成两种首次起点及两个工作区的任务；空闲自动唤起、忙碌排队、离线保留及返回原画布有实际证据。
- [x] 图片级单一写入、单图顺序、多图系列调度和每次 alpha 全新隔离在实际支持的宿主能力下得到验证；并发必须有实际开始与结束证据。
- [x] 任务07已批准独立后继保持前驱原材料只读、独立批准/epoch/契约/预算、唯一活跃后继、同身份冷恢复与暂停迟到保护；两轴问题修复复核后取得实际补缺、保存重开及合法alpha隔离证据。
- [x] 合格组件、独立文字、布局和整屏检查组成完整交付，保存、导出、重开和重复收尾保持正确。
- [x] 关视图继续、宿主重开一次继续、明确暂停、方向替换、晚归结果和历史接续的组合保持原归属、预算及版本保护。
- [x] 新架构使用隔离专项验收工程；原奖励任务的暂停、未知旧请求、批准范围和额度保留，原样本及插件比较不成为本功能完成前置条件。
- [x] 专项真实生图先展示具体最小样本、清单、逐件与总额度、停止条件并取得有效批准；已有 PNG 或模拟证据不替代真实生图验收，旧额度不转作专项额度。
- [x] 产品服务使用 http://127.0.0.1:4325/，更新前保存打开工程并保留原素材，由主代理维护；独立自动化测试使用临时端口且不打开浏览器。
- [x] 同步产品规格、领域术语、适用 ADR、主聊天接入、组件制作、调度、装配和用户入口文档，保留历史决策与证据的实际适用范围。
- [x] 交付清楚区分已通过、失败和未验证项；仅在所有必要验收满足后关闭相关任务，真实能力或样本条件不足的部分保留具体未完成项。

### 独立透明续作的组合验收

- [x] 复核任务07新增alpha-only范围的权威旧solid与图级终态、两代只读材料、历史4/新增2/累计6、跨kind唯一活跃及同批准一次消费；新版本软件、两轴修复复核及零图片公开链路分别留证。
- [x] 实际首轮及合法重试均有fresh none、唯一许可和完整冻结参数、同次原返回/PNG及真实审核证据；未知/保存失败、并发/冷准备恢复、暂停/替换与合法继续沿原身份和预算保护。
- [ ] 合格独立版本经两代谱系补齐根C01，真实入口、反馈、返回画布、普通文字/布局、保存导出及重开保持版本与三段预算；真实失败和未取得合格结果不替代正向验收，A01至A13门槛保持。

### 已批准单次透明续作的组合验收

- [x] 复核[07新增单次范围](07-isolated-alpha-fallback.md#已批准单次透明续作的追加验收)的三代历史6、本次最多1、累计7、新固定提示词及版本、唯一活跃/批准消费和完整原返回，区分软件验证与真实图片质量。
- [x] 真实合格PNG经三代谱系补根C01及独立文字/装配，实际成功反馈、返回、保存导出重开均有证据；失败保留缺件，原验收及A01至A13门槛保持。

## Comments

最终证据与验收边界由实施时追加。

### 2026-11-07 文档与证据矩阵

独立工作树 `.scratch/worktrees/upc-06`、分支 `codex/upc-06`，起始集成 `fa3977159781a4c7f919ecd51332819c7ae4059c`，交付前已同步实际集成 `04adb00bd907f3bdc6cfb3a074aa2e38cd9b4e6c`，包含 `a519c45` 真实证据、`0de0ed0` 零新增接续及历史组件只读展示。已建立 [A01 至 A13 验收矩阵](../evidence/06-acceptance-matrix.md)，分别记录受控、正式服务、真实宿主、实际浏览器及真实图片证据，列出来源版本、隔离样本、当前结论与必要未完成条件。首次选择、独立副本、三图登记、奖励保护及关闭视图后后台零图片执行与实际采用证据已随 `a519c45` 合入并复核；真实宿主退出重开保持未验证。

最小同步产品规格、领域术语、ADR-0008、当前聊天接入、组件制作、装配及验收入口，保留历史决策和证据范围。正式功能规格的验收门槛保持。文档编写未操作产品服务、浏览器、图片工具、运行工程或原奖励任务；纯文档改动复用有效验证，9 份文档新增或更新的 96 个相对链接均存在，A01 至 A13 编号齐全，正式规格未改、06 保持开放，凭据字段值扫描及 `git diff --check` 通过。

01/04 按已有正式证据闭合；其余任务尚有真实未验证条件，06 不填写 Resolution。最终图片流程、宿主退出重开及在途方向替换由主代理继续补验后更新结论。

### 2026-11-07 当前验收快照同步

文档分支 `codex/upc-acceptance-docs` 从实际集成 `b099ab3` 建立，交付前已同步 `83147935ac1986e76127723be23eb20486c4c24c`。已按[逐项矩阵](../evidence/06-acceptance-matrix.md)同步自动创建主聊天全链、03原批次零新增调用浏览器复核、04 revision62实际浏览器导出重开和10八项正式闭合。01/03/04/10已完成；其余任务依其未完成条件保持开放。

本快照真实图片4/7，已审核前三次，amber direct原对象与PNG已保存待审；真实alpha未发生。两个图片级workflow实际执行重叠，原生图片工具时间不重叠。09真实替换位于工具返回后、accept-return前，已覆盖正式规格要求的已发出业务在途结果保全；修复后的保存重开、人工画布及独立任务持久状态仍待补证。两轴审查缺陷已由 `becf91d` 修复并随 `3c09462` 合入，公开回归98/98及合后定向4/4通过，见[修复验证](../evidence/review-fixes.md)；最终两轴定向复核继续记录。宿主退出重开一次继续待用户实际操作，不预先记为通过。

本次核对四文件共111个相对链接均存在，A01至A13各一行，01/03/04/10关闭状态与独立任务一致，06保持开放；`git diff --check`通过。本文档改动复用已有适用产品证据，未另行运行产品、浏览器或图片工具。06的完整组合和最终交付尚未满足，不填写Resolution。

### 2026-11-07 宿主重开前验收快照

本工作树已同步集成 `b3587bd564f180846768bd4994d7aa8778bf6c09`，产品版本 `13cf8b6` 包含原版本展示修复 `7b07d42`。09正式七项已满足并关闭；两轴最终复核均通过。实际浏览器及正式API核对原方向成果已保存、合格1/1且装配0/1、查看原成果并返回原画布；保存重开后的替换记录、原版本/PNG、人工画布、独立amber原候选/owner/run与新方向零预算均保持，见[最终公开状态](../evidence/09-old-version-status-final.json)、[保存重开核对](../evidence/09-status-fixed-reopen-verification.json)、[规格复核](../evidence/review-spec-recheck.md)、[规范复核](../evidence/review-standards-recheck.md)。

当前01/03/04/09/10完成，02/05/06/07/08开放。剩余条件为真实宿主退出重开与一次原owner继续、amber原候选实际审核及最终批次回执、合法真实alpha；当前真实图片仍4/7、前三次已审核。PID40112在4325加载13cf8b6，renew5保留原binding/session；原奖励摘要在宿主重开前仍与接手基线相同，证据见[矩阵](../evidence/06-acceptance-matrix.md)。本次仅同步当前证据及检查链接/状态，不运行产品测试；06完整组合尚未满足，不填写Resolution。

本次四文件123个相对链接均存在，A01至A13各一行；01/03/04/09/10的关闭状态及02/05/06/07/08的开放状态与独立任务一致，`git diff --check`通过。

### 2026-11-07 原owner与原批次闭环

文档基线 `600c5cb9218a1ee9f3b1902ce9c851eb19663b2e`，已逐项核对并关闭05与08，当前01/03/04/05/08/09/10完成、02/06/07开放。原owner真实重开恢复后沿同一原callback审核并完成原请求、释放图级owner，新增调用0；原批次结束3/4合格，缺件与unused3均按原条件保留，不以全部素材合格或整屏定稿作为05/08额外条件。依据见[原child最终回合](../evidence/05-original-owner-native-final.json)、[图级收尾](../evidence/amber-runtime/16-image-closeout.json)、[批次核对](../evidence/08-original-batch-final.json)。

实际浏览器终态、展开历史及返回画布保存已核对；观察器offlineObserved=false如实保留，02真实离线提示仍需补证。07原amber direct合格即停，不制造失败；新violet独立最多4次已批准，但真实alpha尚未发生。产品文档与ADR同步恢复适配、唯一授权、明确预检拒绝原ID接续及未知不重发。06完整组合仍开放，不填写Resolution。

本次仅同步10份文档，179个相对链接均存在，A01至A13各一行；05/08各8项全部勾选且关闭状态与公开证据一致，02/06/07保持开放，原回调仅链接公开白名单摘要。`git diff --check`通过，未运行产品测试。

### 2026-11-08 已批准后继范围与当前快照

当前文档基线 `bbd1246d3dee49289773dd1d381ee306d6275f1e`。正式规格与任务07已纳入[已批准后继提案v1](../samples/alpha-successor/proposal.md)及[独立新增3次批准](../samples/alpha-successor/approval.json)，保留原10项任务及A01至A13门槛。新增软件已合入但尚未部署；99项受控通过、实际图片0，[规格审查](../evidence/review-successor-spec.md)与[标准审查](../evidence/review-successor-standards.md)的两项发现尚待修复复核，新增真实样本在修复后推进。

violet direct真实合格并在1/4后停止，alpha0、余3不移用；原PNG、版本、两条文字和owner释放已有[父级核对](../evidence/07-violet-parent-closeout.json)，独立调用参数审计缺失保持`verification_incomplete`，整屏待审及原页级预检失败独立保留。原三图样本4/7、3/4与原奖励摘要保持。

用户第二次真实重开后，旧真实管道字节与退出前保存磁盘状态已核对，当前原4325正式availability=unreachable、共享preflight ready=false；公开依据见[第二次重开保全](../evidence/02-second-reopen-preservation.json)及[旧真实连接正式API](../evidence/02-real-old-connection-unreachable-api.json)。不将磁盘比对写成运行内存验证，也不把内置浏览器打开请求或URL确认失败视为读取/点击/截图成功。02浏览器断连、草稿保留及新连接恢复仍缺；01/03/04/05/08/09/10保持completed，02/06/07开放。当前前沿为后继审查修复、02浏览器补证，再进行新增范围真实样本；06不填写Resolution。

本次仅同步指定六份文档，167个相对链接均存在，索引仍为10项任务，正式规格A01至A13条文与本次基线逐字一致；完成状态保持01/03/04/05/08/09/10已完成、02/06/07开放。冻结提案SHA、批准的direct0/solid1/alpha2与谱系4、violet及旧连接API证据核对一致，`git diff --check`通过；未运行产品测试。

### 2026-11-08 连接恢复验收闭合与透明补缺现状

文档核对集成`22e95b4410ee8d19d3315e85b243de38c19ae700`。02的正式七项验收已满足并关闭，01/02/03/04/05/08/09/10共8项completed，06/07保持开放。当前Chrome后端83c54f1、前端cf94848，REA的21个恢复动作与11个新profile重开动作分别另含一个起始步骤，全数完成；events采集不完整的限制保留，原内置浏览器、真实宿主及受控回归范围分别记录。 [02最终汇总](../evidence/02-real-browser-final.md)与[任务02](02-project-coordinator-routing.md)包含真实不可用提示、原completed业务只读核对、同一草稿原输入恢复、原选择/文字保持、返回画布、保存成功及重开证据；不重新提交已完成业务。

后继原准备/暂停问题已修复，[规格](../evidence/review-successor-spec-final.md)与[标准](../evidence/review-successor-standards-final.md)限定增量最终复核均0项。实际新增solid1+alpha2已用3/3、两次全新隔离alpha均真实审核失败、透明成品0，C01仍缺；[终态前保全](../evidence/07-successor-before-terminal-preservation.json)核对17项文件字节、原材料/旧预算/回执与原奖励保持。预算耗尽的纯收尾另遇fresh门禁409，尚待修复及原owner终态、释放与0新调用核对；本快照不填写其完成结论。

07合格独立PNG、补缺关联回流、装配与保存导出重开的正向实证尚缺。现终身后继门禁较规格“仅一个活跃”更严；当前仅批准新增3、谱系4，下一批准累计与历史核验须独立范围决定，不修改原标准或现有额度。06最终组合仍缺，不填写Resolution；当前逐项结论及待项见[矩阵](../evidence/06-acceptance-matrix.md)。

新增范围的[独立规格核对](../evidence/review-successor-terminal-history-scope.md)记录终身门禁差异。[合格中间图独立透明续作提案v1](../samples/alpha-intermediate/proposal.md)建议复用已审solid、新增alpha最多2次、累计谱系6；当前仅为待用户决定的提案，未批准、未实施或派发，不视为已有调用许可。

### 2026-11-08 后继失败终态与实际浏览器完成

文档核对集成`ebd4c84`。纯收尾修复`2bb15ac`随`4f26010`合入，17项后继/隔离与5项既有边界共22项受控通过，[两轴复核](../evidence/review-alpha-terminal-final.md)各0项。原4325产品已加载`4f26010`、PID13812；原owner/run沿同一callback执行纯收尾，无新work或许可，原请求failed、owner released、workflowEnded=true、实际仍3/3、unknown0，透明合格0、C01缺件。[最终回执](../evidence/successor-runtime/teal-31f05e17/runtime-final-receipt.json)、[白名单终态](../evidence/successor-runtime/teal-31f05e17/terminal-public-receipt.json)与[图级结束](../evidence/07-successor-official-image-end.json)已公开。冻结本地ledger的actual_calls=null、reserved_calls3保持；实际3次由逐次实参和同次完整返回核对，不回写推算原字段。

[终态后原字节核对](../evidence/07-successor-after-terminal-preservation.json)确认17份文件、前驱task/image/approval、4份既有合格PNG及原奖励摘要保持；[02原已完成业务核对](../evidence/02-real-offline-after-baseline.json)确认状态、更新时间、结果、原草稿和页面未变。[实际Chrome](../evidence/07-rea-successor-failed-closeout.json)的12个动作及起始步骤全部完成，completeness=complete；原1/1与新增3/3、停止原因准确，原结束详情可查看，返回原teal普通文字并保存成功，见[最终画布](../evidence/07-rea-successor-failed-closeout.png)。完整边界见[收尾报告](../evidence/07-real-alpha-failed-closeout.md)。

真实alpha隔离、失败审核与缺件终态收尾已覆盖；合格新PNG、独立版本及补缺关联回流、普通文字装配、保存导出与重开仍缺。01/02/03/04/05/08/09/10共8项completed，06/07开放。终身历史批准门禁差异及下一范围决定见[审查](../evidence/review-successor-terminal-history-scope.md)；[新增alpha最多2、累计6提案v1](../samples/alpha-intermediate/proposal.md)仍未获批准，不实施或派发依赖新批准的部分。violet边界参数审计历史限制继续单列，不改变质量标准或挪用旧额度。

[最终打开工程保全](../evidence/06-final-open-project-preservation.json)于2026-11-08T08:11:38.416Z只读确认唯一打开专项revision87等于磁盘87、editorDirty=false且contentMatchesDisk=true，其余工程未打开。该保存核对不代替尚缺的合格补缺链验收。

### 2026-11-08 独立透明续作已批准及综合验收前沿

真实批准于2026-11-08T12:39:52.125Z记录在基线`7c022e77728d044d00cbfea716aa0ff5efe4d329`，见[冻结提案v1](../samples/alpha-intermediate/proposal.md)及[批准](../samples/alpha-intermediate/approval.json)。仅复用teal/C01已审合格solid，新增direct0、solid0、alpha最多2，历史累计4、本次谱系上限6；旧原7次样本、violet和第一后继旧3次额度各自保留。正式范围归入原07/06，任务总数10及8项completed保持，A01至A13原文不变。

新范围软件尚未合入、实际新调用0/2，旧后继failed/owner released/workflowEnded=true、3/3耗尽、透明合格0继续有效。历史门禁差异由本次新版本受限范围实施，不将新增批准当作完成证明；须先完成软件验证与两轴复核，再执行已批准真实样本，合格补缺及保存导出重开的正向链仍未验证。冻结提案、批准、原证据及历史Comments保持；06/07开放，不填写Resolution。

本次六份文档的275个相对链接均存在且已跟踪；规格A01至A13原文逐行一致，任务仍10项且8项completed，07原13/16勾选及所有历史Comments保持，新增8项未验证。冻结提案与批准和基线逐字节一致，`git diff --check`通过。本次为文档范围同步，产品运行及新增样本结果沿上述证据边界记录。

### 2026-11-08 独立透明续作软件通过与真实图片失败

软件TDD、零图片公开验证及核心/入口修复的新鲜双轴复核通过，见[最终门禁](../evidence/07-intermediate-software-gate.json)。真实入口审阅、批准、同一原请求与返回画布保存见[入口证据](../evidence/07-real-intermediate-entry.md)，实际图片结果见[最终回执](../evidence/intermediate-runtime/teal-dd1f00e7/runtime-final-receipt.json)及[审计](../evidence/intermediate-runtime/teal-dd1f00e7/runtime-audit-receipt.json)。本期真实alpha已用2/2，历史4加本期2达到谱系6/6；两张均因中央实心内面透底孔洞真实审核失败，透明合格0、C01仍缺。原请求failed、task为budget_exhausted、owner released、workflowEnded=true、unknown0，versions与supplementations均为空；旧ledger actual_calls:null保持。

追加组合前两项按软件受控及真实隔离/预算/失败收尾适用证据勾选，故障注入与真实执行分开解释；第三项合格独立版本经根C01补缺、装配及保存导出重开保持未验。07原13/16保持、新追加6/8满足，A01至A13原文/编号不变，仍10项任务、8项completed，06/07保持开放。真实图片失败不改写为软件失败或合格交付，耗尽不产生新许可。

主代理[本期最终收尾报告](../evidence/07-real-intermediate-closeout.md)、[独立复核](../evidence/07-intermediate-final-verification.json)、[原成果保全](../evidence/07-intermediate-after-preservation.json)和[最终保存](../evidence/07-intermediate-final-saved-service.json)补齐浏览器/保护证据。真实Chrome的起始步骤及9个动作全部完成，completeness=complete、page-error0，历史面板核对本期2/2、历史4/4及谱系6后返回原画布保存；唯一打开专项revision98与磁盘一致、editorDirty=false。两次14份关键材料摘要和原终态经独立复核；2旧task/image/approval、17历史材料、4旧PNG及版本元数据、10旧画布对象和reward字节保持。原三图4/7、violet1/4、首后继3/3、本期2/2合计实际10次，分属独立批准，不跨范围转移；当前失败终态的画布保存仍不证明合格补缺、装配和保存导出重开。

本轮最终文档基线`cfe1eac6e81b618b29f6bfaf8c7c1487ebf3e1dc`，12份修改文档的364个相对链接均存在且已跟踪；A01至A13原文、07原16项清单及全部历史Comments保持。10项任务仍8项completed，07追加6/8、06/07开放；冻结提案与批准字节不变，当前2/2、6/6、透明0及原终态与最终回执一致，`git diff --check`通过。纯文档核对复用固定范围受控测试、双轴和真实证据，未运行产品、图片或新增生产操作。

### 2026-11-09 02/05迟到唤醒的组合边界

本次仅补齐02/05原唯一执行与恢复边界：普通业务或诊断终态/unknown不由迟到通知取得新执行许可；新通知限定纯GET后仅claimable:true继续原POST，领取事务内再核对；合法零图片协调恢复/原返回保全仍按独立持久授权及本次精确身份一次领取。软件红绿、100/100必要回归与3/3原owner恢复见[软件证据](../evidence/02-terminal-wake-fix.md)，正式服务及原成果保护按[矩阵E22](../evidence/06-acceptance-matrix.md#新增真实证据)单列。

原10项任务仍8项completed，06/07开放；本期alpha2/2、累计谱系6/6、透明合格0及两张质量fail保持。原验收条文、勾选与历史Comments不改；合格独立PNG、根C01补缺、装配及保存导出重开仍未验。本次软件修复图片调用0，不产生新增调用批准，也不替代上述正向交付。

文档已同步正式证据集成`5d599c5`。[选择器修复](../evidence/02-terminal-wake-review-fix.md)61/61及原owner3/3、[最终两轴复核](../evidence/review-terminal-wake-final.md)0/0与核心100/100按各自范围复用，不相加。[正式零图片报告](../evidence/02-terminal-wake-real-validation.md)记录产品dd65f35/PID53156/4325、负向GET5/5、活跃主聊天r2单次领取和原生verified、后续GET停止；首轮完整性失败/取消保留，增量文件只读1份。实际Chrome保存7动作、新profile重开6动作均complete，原关闭按钮及T001/T003保持；[最终保护](../evidence/02-terminal-wake-final-preservation.json)与更新前完整基线一致，revision98、31材料、三代任务/图片、奖励及两处已有修改保留。该浏览器保存证明原工程与失败终态展示，不替代合格补缺正向链。

本次8份文档354个本地链接均存在且已跟踪；5份任务/状态文档的原正文与历史Comments逐字保留，仅末尾追加，原验收正文及勾选、正式spec、矩阵A01至A13、07和CONTEXT保持。10项任务仍8项completed，06/07开放；更新前与最终保护的完整preserved快照一致，`git diff --check`通过。纯文档验证复用上述适用证据，未另行运行产品、浏览器或图片工具。

### 2026-11-09 单次合格补缺与专项验收完成

文档交付基线`6e2a002`，业务证据见集成`bf0e8420`的[真实收尾](../evidence/07-real-alpha-single-closeout.md)。本次唯一alpha1/1、合格1、unknown0、owner released，独立版本`3b29625d-ff19-489e-aa08-e5656a7cab48`及补缺`d3181224-ac26-4192-9948-633315b1ff1a`保存；同一原PNG在工具返回、版本、导出与549文件完整备份中一致。四段实际预算1/1、3/3、2/2、1/1，谱系7/7；各独立批准实际原三图4/7、violet1/4、首后继3/3、上期2/2、本期1/1，共11次，余量不跨范围转移，旧ledger空字段保持。

根批次投影与明确装配实现`84d5558f`由`65053f41`独立整合；初审唯一P3经全新实施者`6b906306`修复并合入`1ff51266`，[最终fresh双轴](../evidence/review-alpha-single-assembly-final.md)0/0。51项软件验证与48项适用复验有重叠，不相加。现产品PID52896加载`1ff51266`，地址4325；根批次2/2、普通文字3/3、当前页5层，同一计划两次实际采用只保留一个operation。实际整屏revise，视觉定稿待确认。

五个最终真实Chrome场景51步均complete（含5个起始步骤，即46个显式动作），page-error0。真实导出`66233285-dbb1-4e27-9d3d-3d9f9dbc8290`、6文件及manifest、549文件完整备份、5版本/5合格档案逐件核对；产品进程在原4325冷重开并由全新Chrome恢复revision108、相同版本/文字/谱系/revise后保存。原10对象、4旧元数据、3历史task/image、31材料、原奖励及两处已有修改保持。现01至10全部completed，当前实施与验收前沿为空；原奖励仍按自身暂停/未知及批准状态独立待续。

原direct、solid后继及上期alpha-only均为已结束历史范围。原13/16、6/8、旧未勾质量项和旧失败回执保留其当时事实；它们不再列为当前待执行样本。当前同类必需正向要求，由已批准单次续作的同一合格PNG及完整链逐项满足，不将旧失败图或根请求改成成功。

| 当前交付义务及历史对应项 | 本次实际满足方式与证据 |
| --- | --- |
| 原基础第5项：图级真实审核、提交与工程回流；原后继第8项：真实隔离、工具、审核和回流（A05/A06） | 唯一fresh none、最小完整包、唯一许可、同次原对象/PNG、原尺寸深浅底审核，实际1/1合格、unknown0、owner释放；[原生图片核验](../evidence/07-alpha-single-native-image-verification.json)、[独立运行核对](../evidence/07-alpha-single-runtime-verification.json)。 |
| 上期追加第6项的实心内面、边框及高光要求（A05/A06） | 旧两张质量fail保持；本次2172×724原PNG通过图级真实审核及四块1:1检查，[原像素审核](../evidence/alpha-single-runtime/teal-eed547b7/edge-review-native-pixels.json)与[边缘复核](../evidence/07-alpha-single-edge-verification.json)支持当前pass。 |
| 原后继第7项、上期追加第8项的独立版本与根C01补缺（A06/A09） | 版本3b29625d与补缺d3181224保存完整三代；当前成员qualified/error:null，根requestStatus failed及无binding保持，[当前投影](../evidence/07-alpha-single-current-production-verification.json)及[最终装配](../evidence/07-alpha-single-assembly-final-verification.json)。 |
| 普通文字、明确装配、整屏审核与重复收尾（A07/A08/A10） | 根批次组件2/2、文字3/3、2图片+3普通文字共5层；同一计划两次采用仅一个operation，原对象保持；实际整屏revise，符合素材合格与整屏待调整分别展示，[最终装配](../evidence/07-alpha-single-assembly-final-verification.json)、[浏览器核对](../evidence/07-alpha-single-browser-final-verification.json)。 |
| 保存、导出、冷重开、预算及文档一致性（A08/A09/A11/A12） | 原PNG、版本和四段预算1+3+2+1=7保持；导出6文件及manifest、完整备份549文件、5版本/5合格档案逐件匹配；产品进程+全新Chrome恢复revision108、磁盘一致，[导出](../evidence/07-alpha-single-export-verification.json)、[备份](../evidence/07-alpha-single-backup-files-verification.json)、[最终保存](../evidence/07-alpha-single-final-saved-service.json)、[保护](../evidence/07-alpha-single-final-preservation.json)。 |

真实宿主接入、空闲唤起、离开视图继续、宿主重开与原owner恢复，沿矩阵E1至E22中原适用证据保持；本次冷重开仅证明产品进程及全新Chrome，不追加新的Codex宿主重开结论。原图片级workflow区间重叠不外推为原生图片工具同时运行，violet历史边界参数限制保持。暂停、方向替换、未知及保存中断的故障保护按公开受控证据解释；本期实际图像未发生这些故障。

本次10份文档的484个本地链接均可定位；规格与矩阵A01至A13原行、07旧13/16和6/8勾选、06上期组合勾选及全部原Comments保持。当前07单次5/5、06主验收11/11及新组合2/2已按上述证据核对，10项任务均有completed记录。纯文档验证复用适用产品证据，未重跑历史长测或操作产品/图片；`git diff --check`通过。
