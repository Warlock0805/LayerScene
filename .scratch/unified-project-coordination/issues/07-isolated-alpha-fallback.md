# 07：质量失败后的隔离透明回退

Status: ready-for-agent

**Resolution:** completed

规格：[工程主聊天与分层执行规格](../spec.md)。统一实施规则与任务关系见[实施索引](../ticket-plan.md)。

**What to build:** 在direct候选真实审核失败且原契约允许时，沿transparent-first-v3完成solid与alpha回退；对已审direct失败且旧范围停止的组件，按已批准新增范围建立独立后继批准、契约、执行期与预算，从solid补缺，原契约和账本只读保留。对已审合格solid，按独立新增批准以新版本建立仅alpha的独立透明续作，按相应冻结路线核对两代或三代历史终态、累计预算及跨kind唯一活跃关系，单次范围冻结完整提示词且无重试。每次alpha及合法重试均使用全新隔离执行者；失败、未知、保存受阻和能力不足保持真实状态及原返回。

**Blocked by:** [03：单图组件制作与合格素材回流](03-image-coordination.md)

**验收覆盖：** A05、A06

当前任务已完成：本次单次范围5/5及同一合格PNG的根补缺、文字装配、导出和冷重开满足现行交付义务。原基础/后继13/16及上期追加6/8为已结束历史样本快照，旧未勾质量与原失败结论保留；逐项当前证据映射见文末。

## 验收

- [x] direct 合格即结束该件；只有真实质量失败且满足原预算、超时、熔断和停止条件时才进入 solid，只有合格中间图才能进入 alpha。
- [x] 每次 alpha 及其合法重试都创建全新 fork_turns="none" 执行者，不继承父聊天、源截图、组件清单、其他候选或历史输入。
- [x] alpha 输入仅含该角色允许的合格中间图及摘要、完整冻结提示词与工具参数、attempt、一次调用限制、独立保存路径和必要治理信息；完整批次批准由图片级协调者核验。
- [x] alpha 执行者查看唯一中间图并原样使用冻结参数与唯一许可，保存同次完整原返回及原 PNG，返回规范短回执，不修改图级账本或工程。
- [ ] 图片级协调者校验返回归属并完成真实单件审核、提交和工程回流；保持原 PNG 内容、原预算与图级唯一写入边界。
- [x] 重试、迟到返回、保存失败和未知调用保持原 attempt 语义，不借新执行者重置额度或绕过停止条件。
- [x] 宿主不支持嵌套委派时，可由主协调者代建 alpha 并转交规范回执，但输入隔离、唯一许可和账本所有权必须保持；条件不满足时只阻塞依赖项并准确展示原因。
- [x] 协议测试验证输入、许可和返回边界；专项样本批准后取得真实全新执行者、实际图片工具、审核与交付证据，不能用受控返回替代真实链路。

### 已批准独立后继的验收

依据[提案v1](../samples/alpha-successor/proposal.md)及[批准](../samples/alpha-successor/approval.json)，继续归入本任务。

- [x] 审阅、批准及首次派发通过原冻结工作流只读核验前驱真实direct质量失败、源图/清单/身份、审核、完整原返回与PNG摘要、owner/run、锁及停止状态；材料变化或不明执行权阻止新调用。
- [x] 后继使用独立批准、request/task、contract、epoch、owner/run与预算，保留前驱引用及补缺关联；原contract/task/attempt、审核、返回、owner/run、旧预算和receipt保持原字节、原语义。
- [x] 原teal/C01的1/1与新增最多3次分别展示，新增direct0、solid1、alpha2，谱系上限4；同前驱仅一个活跃后继，同批准仅消费一次，不转移其他样本未用额度。
- [x] 准备/保存中断、并发及冷重开沿同一后继身份和原新增批准恢复；未知不重派，保存失败先核对原事务，不因已持久任务而永久无法恢复，也不另建身份绕过唯一性。
- [x] solid质量失败即停，合格透明solid提前交付；合格中间图才进入alpha，最多两次、每次fresh none且不重做solid。保持最小完整输入、唯一许可和同次原返回保全。
- [x] 前驱或原装配批次暂停、明确方向替换及其他停止条件保护后继；迟到结果按原归属保存，暂停期间延后自动画布应用，恢复不得改写旧成员历史或新开额度。
- [ ] 合格新PNG经独立版本和明确补缺关联回流，普通文字、装配、保存导出及重开保持谱系与分段预算可追溯；软件两轴发现修复复核通过后再进行真实样本。
- [ ] 已批准后继的实际执行者、工具、审核、回流及每次alpha全新隔离取得真实证据；未触发alpha仍保留未验证，不用受控结果或质量口径变更替代。

### 已批准合格solid独立透明续作的追加验收

依据[冻结提案v1](../samples/alpha-intermediate/proposal.md)、[原生用户批准](../samples/alpha-intermediate/approval.json)及[正式范围](../spec.md#已审合格solid的独立透明续作)，继续归入本任务；以下为新范围适用检查，原16项及13项已满足状态保持。

- [x] 审阅、批准及首次派发只读核验权威合格solid的原审核、attempt、完整返回和PNG，连同原源图/清单/根C01身份及两代历史；前次图级执行真实结束、owner释放，无未知/在途/待保存返回及已有合格补缺，客户端任意PNG或材料漂移被拒绝。
- [x] 新固定工作流版本仅alpha，独立批准、request/task、contract、epoch和owner/run；direct0、solid0、alpha最多2，首轮同样fresh none，不重做direct或solid，不改变旧冻结资源及契约。
- [x] 原direct1/1与第一后继3/3逐字节只读，本次最多2次独立核对；历史累计4、新增上限2、谱系上限6可追溯，不转移原7次样本、violet、旧3次或奖励额度，不反填旧ledger空字段。
- [x] 唯一活跃关系跨solid后继与alpha续作kind覆盖同根谱系；真实历史终态可在新批准下续作，同一新批准只消费一次，并发与冷重开不形成第二个活跃分支或重复调用权。
- [x] 准备/保存中断沿同一批准、requestId与完整冻结输入恢复；登记、派发或未知后核对原事务。未知、保存失败、归属不明或材料变化停止新调用，不重生替代保存或借新身份恢复额度。
- [ ] 首轮及合法重试均有全新隔离、最小完整冻结包、唯一许可、同次完整原返回/原PNG及真实审核证据；合格即停，首次真实质量失败才可第二次，累计最多2次，实心内面、边框及高光保持。
- [x] 暂停、方向替换、熔断及停止保护在准备、派发、迟到回流和恢复时生效；原返回按原版本保存，受保护范围延后自动画布应用，用户停止后不自动恢复。
- [ ] 合格PNG入独立版本，经两代谱系明确补齐根teal/C01；原失败/receipt、普通文字和布局保护，实际保存、导出、重开可追溯版本、原PNG及三段预算；TDD、两轴修复复核和零图片公开流程先通过，真实失败及未验证项分别记录。

### 已批准单次透明续作的追加验收

依据[提案v1](../samples/alpha-interior-preservation/proposal.md)及[原生批准](../samples/alpha-interior-preservation/approval.json)，沿用原质量门槛与历史检查，不改写以上验收或失败。

- [x] 权威核对三代历史终态、owner释放、全部原材料及实际消耗6，唯一已审solid和根C01一致；无未知/在途/待保存/暂停/替换及已有合格补缺，客户端任意图片、漂移或自报消耗被拒绝。
- [x] 新固定版本与独立身份只允许direct0、solid0、alpha1，历史6与新增1及累计7分开保存显示；跨kind唯一活跃、同批准一次消费，准备并发及冷恢复保持同身份，旧资源/契约/批准/账本/回执保持原字节。
- [x] 冻结提案完整提示词及唯一solid参数，实际一次fresh none、最小包、唯一许可、同次原返回和PNG保存/展示/真实审核；无重试，未知或保存失败核对同次原返回。
- [x] 暂停、替换、熔断、身份或材料变化在准备/派发/迟到回流及恢复时保护原归属；单次质量失败结束，不新增许可、不自动换工具或算法修补原PNG。
- [x] 真实合格独立版本经三代谱系补齐根C01，原失败及普通文字/布局保护，实际入口反馈、返回画布、装配/整屏审核/保存导出重开保持原PNG和四段预算；TDD、两轴修复复核及零图片公开链路先通过。

## Comments

实施时追加实际检查、代码版本与证据；受控测试和真实执行分别记录。

2026-11-07：软件实现 `3b27016`，已在 `codex/upc-07` 合入最新集成 `0957e66`（验证版本 `16b2155`）。新 alpha 使用实际委派绑定、最小冻结任务包、独立原返回保存、完整对象与 PNG 摘要、原 owner/runId 及唯一 attempt 校验；批准的可选阶段上限透传原账本，历史在途接收保持原冻结协议。TDD 和工程公开边界验证覆盖保存受阻、合法新执行者重试、迟到、unknown、外层断连及阶段 cap。

相关五文件初轮 96 项中 95 项通过，唯一旧 UI 文案断言已同步当前产品并单项复验通过；新隔离、恢复和历史兼容三项关键链路 3/3，合入集成后的 alpha 与永久停止保护 35/35、制作装配保存入口 1/1。详见[协议验证证据](../evidence/07-isolated-alpha-protocol.md)。本次实施的实际图片工具调用为 0，真实 alpha、实际视觉审核与回流验收保持开放。

### 2026-11-08 新增已批准范围与当前验收

文档基线 `bbd1246d3dee49289773dd1d381ee306d6275f1e`。2026-11-07T10:06:54.696Z的原生用户事件已批准后继功能及独立新增最多3次，提案v1 SHA为`42861ad14cbf6155694c602965e49b5de4452d9c85a3c35f0f8ef4a26474228e`；该批准继续有效。新增范围已同步正式规格与本任务，原契约、原失败与旧账本不改。软件`d6fab93`已随`f56bcb5`合入，99项受控验证通过、真实图片0，见[软件证据](../evidence/07-fallback-successor-software.md)。尚未部署或完成新范围真实验收。

两轴审查发现准备中断后同批准冷恢复永久受阻（P1）、暂停原批次后的后继迟到交付仍自动入画布（P2），均待单一修复者处理、回归和复核。正式报告见[规格审查](../evidence/review-successor-spec.md)与[标准审查](../evidence/review-successor-standards.md)，已交单一全新修复者处理；不把99项通过写成两问题已解决。

violet独立样本direct真实合格，调用1/4后按成功即停，solid/alpha均0、unused3不移用，原PNG与两条文字已保存且owner释放；[父级核对](../evidence/07-violet-parent-closeout.json)和[图级回执](../evidence/violet-runtime/production-final-receipt.json)分别记录。其调用边界独立参数文件缺失，保持`verification_incomplete`；整屏仍待审核，原页级收尾资料预检失败保留。真实alpha仍未发生，07不填写Resolution。

### 2026-11-08 真实后继执行与剩余验收

文档基线`22e95b4`。原准备中断同身份接续及暂停迟到装配问题已完成修复；[规格最终复核](../evidence/review-successor-spec-final.md)和[标准最终复核](../evidence/review-successor-standards-final.md)各0项，受控故障覆盖与实际样本分别记录。

独立后继实际执行solid1+alpha2，新增3/3耗尽、谱系为原1+新增3=4；合格中间图后两次alpha分别实际创建全新fork_turns="none"执行者，冻结最小包、调用边界完整参数、唯一许可、同次原对象/原PNG与深浅底单件审核均保留。两个alpha候选均因主体实心内面损伤与透底真实驳回，透明合格0、C01仍缺。公开[终态前保全](../evidence/07-successor-before-terminal-preservation.json)锁定运行审计SHA`39af324b4ae00800804f5ad04ba3146203dac85239c9d308281afa5df8b5e59a`并核对17项原文件字节；旧材料、旧预算和原receipt保留。完整实参、原返回、审核及委派记录本地保留，尚未作为独立相对链接入库。

真实隔离、参数、保存和失败审核已有覆盖；预算耗尽纯收尾被fresh门禁409阻塞，等待修复、原owner沿原callback终态与图级释放及0新增调用，不将workflowEnded=false写成完成。合格新PNG独立版本、补缺关联回流、普通文字装配及保存导出重开的正向链仍未满足，现3/3不能继续调用。

规格允许至多一个活跃后继，当前实现另以已有独立批准阻止同前驱后续批准，形成更严的终身门禁。现有效批准只覆盖本次新增3和谱系4；下一批准累计与历史核验需要独立范围决定。本轮不更改门禁、冻结提案、批准或原验收标准，不移用其他样本余量。07继续开放，不填写Resolution。

新增范围的[独立规格核对](../evidence/review-successor-terminal-history-scope.md)记录终身门禁差异。[合格中间图独立透明续作提案v1](../samples/alpha-intermediate/proposal.md)建议复用已审solid、新增alpha最多2次、累计谱系6；当前仅为待用户决定的提案，未批准、未实施或派发，不视为已有调用许可。

### 2026-11-08 后继失败终态与实际浏览器完成

文档核对集成`ebd4c84`。纯收尾修复`2bb15ac`随`4f26010`合入，17项后继/隔离与5项既有边界共22项受控通过，[两轴复核](../evidence/review-alpha-terminal-final.md)各0项。原4325产品已加载`4f26010`、PID13812；原owner/run沿同一callback执行纯收尾，无新work或许可，原请求failed、owner released、workflowEnded=true、实际仍3/3、unknown0，透明合格0、C01缺件。[最终回执](../evidence/successor-runtime/teal-31f05e17/runtime-final-receipt.json)、[白名单终态](../evidence/successor-runtime/teal-31f05e17/terminal-public-receipt.json)与[图级结束](../evidence/07-successor-official-image-end.json)已公开。冻结本地ledger的actual_calls=null、reserved_calls3保持；实际3次由逐次实参和同次完整返回核对，不回写推算原字段。

[终态后原字节核对](../evidence/07-successor-after-terminal-preservation.json)确认17份文件、前驱task/image/approval、4份既有合格PNG及原奖励摘要保持；[02原已完成业务核对](../evidence/02-real-offline-after-baseline.json)确认状态、更新时间、结果、原草稿和页面未变。[实际Chrome](../evidence/07-rea-successor-failed-closeout.json)的12个动作及起始步骤全部完成，completeness=complete；原1/1与新增3/3、停止原因准确，原结束详情可查看，返回原teal普通文字并保存成功，见[最终画布](../evidence/07-rea-successor-failed-closeout.png)。完整边界见[收尾报告](../evidence/07-real-alpha-failed-closeout.md)。

真实alpha隔离、失败审核与缺件终态收尾已覆盖；合格新PNG、独立版本及补缺关联回流、普通文字装配、保存导出与重开仍缺。01/02/03/04/05/08/09/10共8项completed，06/07开放。终身历史批准门禁差异及下一范围决定见[审查](../evidence/review-successor-terminal-history-scope.md)；[新增alpha最多2、累计6提案v1](../samples/alpha-intermediate/proposal.md)仍未获批准，不实施或派发依赖新批准的部分。violet边界参数审计历史限制继续单列，不改变质量标准或挪用旧额度。

清单勾选按上述真实与受控证据的适用范围：已验证隔离、参数、唯一许可、实际失败审核/短回执交付、原事务终态、预算与单写保护；准备/暂停/未知等故障边界由既有公开受控回归覆盖。含PNG工程回流、合格独立版本/补缺和保存导出重开要求的三项继续未勾；实际失败回执交付不声明合格素材回流。

### 2026-11-08 合格solid独立透明续作批准与当前状态

基线`7c022e77728d044d00cbfea716aa0ff5efe4d329`已记录真实用户于2026-11-08T12:39:52.125Z批准新增功能及独立最多2次alpha。批准绑定[提案v1](../samples/alpha-intermediate/proposal.md)原字节SHA`12d665831dbcf4c834c553d848ab4f0d10f61695bb80c792e6fbaee0bad1e0b3`及原生用户第14502行SHA`9a2074c35fc74c983bdd3da2a291ec2a89fdeba3152245ff2c310799a2573baa`，详见[批准](../samples/alpha-intermediate/approval.json)。提案状态行和以上历史Comments保留当时事实；本新增范围已批准并同步正式规格。

旧后继仍failed、owner released、workflowEnded=true，已用3/3且透明合格0；历史direct1/1及旧3次保持，本次最多2次、累计6。新软件尚未合入，实际新图片0/2；历史终身门禁差异随本次受限新版本实施及累计核验处理，不能据批准跳过实现与验证。原验收13/16已满足、3项正向链保持未勾；追加8项均未验证，不降低A01至A13要求。8项任务保持completed，07与06开放，不填写Resolution。

### 2026-11-08 独立透明续作真实2/2终态

新增工作流10项、应用7项、完整编辑器DOM追加1项及旧兼容3项通过；核心全新双轴0/0，入口异步归属修复及同事务快照问题经单一全新实施者修复、30项DOM与2项旧面板通过，最终全新双轴0/0。软件依据见[工作流验证](../evidence/07-alpha-intermediate-workflow.md)、[应用验证](../evidence/07-alpha-intermediate-app.md)和[最终门禁](../evidence/07-intermediate-software-gate.json)，各测试组适用范围分别保留，不累加成唯一测试数。

本期真实alpha已用2/2，历史4加本期2达到谱系6/6；两张均因中央实心内面透底孔洞真实审核失败，透明合格0、C01仍缺。原请求failed、task为budget_exhausted、owner released、workflowEnded=true、unknown0，versions与supplementations均为空；旧ledger actual_calls:null保持。[最终回执](../evidence/intermediate-runtime/teal-dd1f00e7/runtime-final-receipt.json)与[运行审计](../evidence/intermediate-runtime/teal-dd1f00e7/runtime-audit-receipt.json)记录两个不同全新fork_turns="none"执行者，完整参数、唯一solid摘要、原对象/原PNG、展示、短回执和真实审核。第二次仅在第一次已保存且真实内容失败后派发；结束后纯收尾无新work或许可。

追加验收6/8按适用证据勾选：资格及权威材料、独立alpha-only、分段预算与旧材料、跨kind唯一活跃/批准一次消费、并发冷恢复/未知保存、暂停替换停止保护由公开受控验证及本期实际执行分别支持。原16项仍13项满足。追加第6项含“实心内面、边框及高光保持”，因真实质量失败保持未勾，尽管其中隔离与返回保全部分已有实际证据；第8项的合格版本、补缺装配及保存导出重开仍未取得。此勾选不将受控故障路径描述为真实故障，也不把内容驳回当作合格回流。

当前8项completed及06/07开放保持，原A01至A13和质量标准不变；本期2/2及谱系6/6耗尽，无剩余新增调用权。原三图、violet及奖励范围各自保留。

主代理[本期最终收尾报告](../evidence/07-real-intermediate-closeout.md)、[独立复核](../evidence/07-intermediate-final-verification.json)、[原成果保全](../evidence/07-intermediate-after-preservation.json)和[最终保存](../evidence/07-intermediate-final-saved-service.json)补齐浏览器/保护证据。真实Chrome的起始步骤及9个动作全部完成，completeness=complete、page-error0，历史面板核对本期2/2、历史4/4及谱系6后返回原画布保存；唯一打开专项revision98与磁盘一致、editorDirty=false。两次14份关键材料摘要和原终态经独立复核；2旧task/image/approval、17历史材料、4旧PNG及版本元数据、10旧画布对象和reward字节保持。原三图4/7、violet1/4、首后继3/3、本期2/2合计实际10次，分属独立批准，不跨范围转移；当前失败终态的画布保存仍不证明合格补缺、装配和保存导出重开。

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
