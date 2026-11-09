# 工程主聊天实施索引

Status: ready-for-agent

当前完成：01/02/03/04/05/06/07/08/09/10（10项）；当前实施与验收前沿为空。07单次范围5/5及06当前组合均有实际证据，历史失败执行期保留。最新结论见文末完成记录及[验收矩阵](evidence/06-acceptance-matrix.md)。

规格：[工程主聊天与分层执行规格](spec.md)。接手材料：[交接结果](handoff-received.md)、[方案核对记录](design-review.md)。产品行为及任务拆分已确认，以下独立任务可按依赖交给智能体实施。

## 实施任务

每项交付覆盖对应入口、请求、持久状态、结果反馈及必要验证。保留已有 01 至 06 编号，新增 07 至 10；按依赖推进，不按编号大小判断执行顺序。每项任务独立成文件，验收证据追加到对应任务。

1. **[01：当前聊天接入与双工作区零图片闭环](issues/01-handoff-host-baseline.md)**。阻塞项：无。交付：核对并接续原开发成果，从当前聊天接入工程；设计类与组件类零图片请求经两个工作区交给同一真实主聊天，回执可保存和重开。覆盖 A01、A02、A09、A10 的基本路径。
2. **[02：编辑器首次准备与主聊天自动唤起](issues/02-project-coordinator-routing.md)**。阻塞项：01。交付：从编辑器创建或选择主聊天，后续复用；提交时空闲自动唤起、忙碌准确排队、离线保留提示，重复提交只执行一次。覆盖 A01、A02、A08、A10。
3. **[03：单图组件制作与合格素材回流](issues/03-image-coordination.md)**。阻塞项：01。交付：一张源图的清单确认后，由一个图片级协调者按序完成 direct 制作、真实单件审核、原返回保存与工程入库；失败、未知与保存阻塞分别展示。覆盖 A05、A06、A10 的单图路径。
4. **[04：合格组件与文字的界面装配](issues/04-workspaces-delivery.md)**。阻塞项：01。交付：使用已有合格 PNG 或新回流素材，完成文字、布局、整屏检查、保存导出及重开；保留草稿与人工修改，区分素材合格和整屏结果。已有 PNG 可独立验证，因此不依赖 03。覆盖 A07、A09、A10。
5. **[05：离开视图继续与中断后恢复](issues/05-history-recovery.md)**。阻塞项：02、03。交付：关闭或切换视图后已批准任务继续；退出宿主或断连后，重开点击一次“继续”，核对原执行者、调用与返回后恢复，保留明确暂停，重复操作保持幂等。覆盖 A08、A10。
6. **[06：专项完整流程验收与使用文档](issues/06-acceptance-docs.md)**。阻塞项：04、05、09、10。交付：在隔离工程串起统一入口、制作、装配、替换与恢复，完成真实宿主及浏览器验收并同步文档。专项生图先确认具体样本预算，原奖励任务独立待续。覆盖 A01 至 A13。
7. **[07：质量失败后的隔离透明回退](issues/07-isolated-alpha-fallback.md)**。阻塞项：03。交付：direct真实审核失败后按原契约进入solid → alpha；已审失败且旧范围停止的组件可按独立新增批准建立后继契约、执行期及预算，从solid补缺，前驱原契约/账本/receipt只读保留；合格solid可按独立批准建立仅alpha的新版本续作，按冻结路线核对两代或三代历史与累计预算、跨kind唯一活跃。每次alpha使用全新隔离执行者、最小输入和唯一许可，结果按原归属回流并可追溯补缺。覆盖A05、A06。
8. **[08：多图批次确认与系列调度](issues/08-multi-image-scheduling.md)**。阻塞项：03。交付：制作前完成整批识别、系列排序、跨图去重和逐图清单；一次确认后，同图和同系列按序执行，独立系列在最多两项及真实容量内执行，批次准确汇总缺件。覆盖 A03、A04、A06。
9. **[09：方向替换与旧版本在途结果保全](issues/09-direction-replacement.md)**。阻塞项：07、08。交付：明确替换时暂停受影响范围的新生成和重试，已发出结果归旧版本，其他独立项继续；草稿和备选保持各自语义，新范围按实际变化核对预算。覆盖 A08、A13。
10. **[10：历史工程接续与执行权保护](issues/10-historical-project-continuation.md)**。阻塞项：01。交付：打开历史工程、明确接续主聊天并处理旧请求和迟到结果，保留原认证、冻结规则及预算；独立备份可查看编辑历史而不继承原执行权，合法停止未开始批次保持持久有效。覆盖 A08、A09。

## 依赖与实施规则

首个可开始任务为 01。之后依据实际完成状态选择阻塞项均已通过的任务。02、03、04、10 可在 01 后分别推进；05 在 02、03 后，07、08 在 03 后，09 在 07、08 后，06 在全部实现切片通过后执行综合验收。

每项任务自行完成对应行为与必要验证，06 负责跨流程组合及最终文档，不承担前序切片遗漏的基础验证。固定产品服务地址、原始数据保护与真实证据边界贯穿全部任务。

如果使用开发子代理，应明确文件所有权并保留其他人的改动，产品服务由主代理维护。业务运行时的 subagent 能力按规格实现，开发时是否委派不替代产品验收。

任务顶部 `Status:` 是分诊标签。全部验收满足后才添加 `**Resolution:** completed`，并在 `Comments` 追加实际检查、代码版本及证据。未通过或未验证项保持开放。

## Comments

任务拆分已确认；各项完成状态以独立任务的验收证据为准。

2026-11-07：任务 01 已在集成 `873e67b` 完成软件、真实宿主、实际浏览器和保存重开验收；下一可执行集合为 02、03、04、10。图片调用仍为 0；专项批准额度与停止条件见 `samples/sample-plan.md`。

### 2026-11-07 当前验收快照

集成基线 `83147935ac1986e76127723be23eb20486c4c24c`。01、03、04、10已按各自正式条件关闭；02、05、06、07、08、09仍开放，状态以各任务及[矩阵](evidence/06-acceptance-matrix.md)为准。

- 02自动创建一个新主聊天、独立核验、原零图片建议回流及实际浏览器保存刷新已通过；真实离线/宿主重开组合仍待验证。
- 03原批次零新增调用浏览器核对及两件质量终态已通过。04最终实际浏览器导出与重开为revision62。10八项正式验收闭合，旧owner/迟到结果的隔离公开测试与实际浏览器证据分别保留。
- 真实图片已用4/7，前三次已审核；amber direct原返回保存待审。两个图片级workflow执行区间重叠，两个原生图片工具区间不重叠；真实alpha尚未发生。
- 09明确替换发生在真实工具返回后、原accept-return前；已覆盖已发出业务在途结果保全，不称工具pending。修复后的保存重开及独立任务持久状态继续由主代理补验。
- 两轴审查发现的独立修复 `becf91d` 已随 `3c09462` 合入，公开回归98/98及合后定向4/4通过，见[修复验证](evidence/review-fixes.md)；最终两轴定向复核继续记录。真实宿主退出重开待用户实际操作，06不提前关闭。

### 2026-11-07 宿主重开前验收快照

集成 `b3587bd564f180846768bd4994d7aa8778bf6c09`，产品 `13cf8b6`。01、03、04、09、10已完成；02、05、06、07、08保持开放。09浏览器原成果查看与返回、保存重开后原版本/画布/独立amber保持，以及两轴最终复核均通过，见[矩阵](evidence/06-acceptance-matrix.md)、[任务09](issues/09-direction-replacement.md)。

剩余仅为真实宿主退出重开与一次原owner继续、amber原候选审核及图级/批次收尾、合法真实alpha。真实图片仍4/7，前三次已审核；原批准及停止条件保持。06当前只同步快照，不作最终完成声明。

### 2026-11-07 原owner恢复与原批次收尾

集成文档基线 `600c5cb9218a1ee9f3b1902ce9c851eb19663b2e`。05八项恢复与08八项批次条件已满足并关闭；当前01/03/04/05/08/09/10完成，02/06/07开放。真实宿主重开后同一原owner完成原候选审核、回写和释放，新增图片调用0。原批次结束、3/4合格、原调用4/7，teal/C01缺件及amber unused3保留；图级区间重叠，图片工具没有重叠。见[矩阵](evidence/06-acceptance-matrix.md)、[恢复](issues/05-history-recovery.md)、[批次](issues/08-multi-image-scheduling.md)。02真实离线提示与07独立violet合法alpha继续补证，06保持开放。

### 2026-11-08 已批准后继范围及验收前沿

当前文档基线 `bbd1246d3dee49289773dd1d381ee306d6275f1e`。任务仍为原01至10；07已纳入用户批准的已审direct失败件独立后继回退及teal/C01新增最多3次（direct0、solid1、alpha2，原1/1与新增3的谱系上限4），依据[提案](samples/alpha-successor/proposal.md)、[批准](samples/alpha-successor/approval.json)和[正式规格](spec.md)。后继软件已合入、99项受控通过但真实调用0，两项审查发现待修复复核；不视为07验收通过。

01/03/04/05/08/09/10保持completed，02/06/07开放。当前可执行前沿为后继两轴问题修复与复核、02真实浏览器断连/草稿保留/恢复补证，随后执行新增scope的真实样本。violet已direct合格1/4并停止，alpha0、余3不移用；原三图样本仍4/7、3/4，原奖励SHA不变。第二次真实重开后的旧连接正式API已不可达，实际浏览器链仍缺，见[矩阵](evidence/06-acceptance-matrix.md)。

### 2026-11-08 02闭合与当前验收前沿

文档基线`22e95b4410ee8d19d3315e85b243de38c19ae700`。02的正式七项验收已满足并关闭，01/02/03/04/05/08/09/10共8项completed，06/07保持开放。当前Chrome后端83c54f1、前端cf94848，REA的21个恢复动作与11个新profile重开动作分别另含一个起始步骤，全数完成；events采集不完整的限制保留，原内置浏览器、真实宿主及受控回归范围分别记录。 依据[02最终证据](evidence/02-real-browser-final.md)和[任务02](issues/02-project-coordinator-routing.md)，已补齐真实不可用连接提示、原草稿/选择保留、原completed请求只读核对、恢复原输入、返回、保存及重开。

后继原准备/暂停问题修复的两轴最终复核均0项，实际新增solid1+alpha2共3/3耗尽，alpha两次质量失败、透明合格0；原材料、原预算与回执保持，终态收尾尚待fresh门禁修复及原owner核对。07合格补缺、装配与保存导出重开尚缺，下一批准累计与终身后继门禁差异需独立范围决定，当前不扩额或新生图。当前前沿为后继纯收尾修复与终态证据、未完成的正向补缺链及06最终组合；见[07](issues/07-isolated-alpha-fallback.md)与[矩阵](evidence/06-acceptance-matrix.md)。

新增范围依据为[后继历史门禁规格核对](evidence/review-successor-terminal-history-scope.md)及[合格中间图独立透明续作提案v1](samples/alpha-intermediate/proposal.md)。提案的新增alpha最多2、累计谱系6尚未批准，不实施或派发依赖新增批准的部分；原预算内纯收尾继续。

### 2026-11-08 后继失败收尾当前结论

文档基线`ebd4c84`。预算耗尽纯收尾已修复、22项受控通过且两轴0项；产品4f26010/4325，原owner同callback完成failed、释放及workflowEnded=true，实际3/3、unknown0、透明0/C01缺件。原材料及17文件、4份既有PNG和原奖励摘要保持；实际Chrome12个动作另含起始步骤、complete，结束详情、分段预算、停止原因、返回普通文字及保存成功均通过，见[真实收尾报告](evidence/07-real-alpha-failed-closeout.md)。

8项completed=01/02/03/04/05/08/09/10；06/07开放原因是合格补缺回流及保存导出重开的正向链尚缺、下一范围/累计预算决定及历史门禁差异未解决。[新增最多2次alpha、累计6提案](samples/alpha-intermediate/proposal.md)仍未批准；现有效3/3收尾不产生新调用权。violet参数审计历史限制继续保留；当前逐项范围见[矩阵](evidence/06-acceptance-matrix.md)。

### 2026-11-08 合格solid独立透明续作当前快照

基线`7c022e77728d044d00cbfea716aa0ff5efe4d329`记录2026-11-08T12:39:52.125Z真实用户批准[提案v1](samples/alpha-intermediate/proposal.md)新增功能及独立最多2次alpha，见[批准](samples/alpha-intermediate/approval.json)。当前正式范围见[规格](spec.md#已审合格solid的独立透明续作)、[07追加验收](issues/07-isolated-alpha-fallback.md#已批准合格solid独立透明续作的追加验收)和[06组合验收](issues/06-acceptance-docs.md#独立透明续作的组合验收)。任务仍为原10项，01/02/03/04/05/08/09/10共8项completed，06/07开放。

仅复用teal/C01权威合格solid，本次direct0/solid0/alpha最多2，原direct1/1及第一后继3/3只读，历史累计4、谱系上限6。新版本实现跨kind唯一活跃、历史终态核验与同批准一次消费，不转移旧额度。当前新软件尚未合入、新图片0/2；原后继failed、owner已释放、透明合格0。前沿为新范围软件TDD、两轴审查修复复核及零图片公开验证，随后按批准及停止条件执行真实alpha；合格独立版本补齐根C01、装配和保存导出重开及06最终组合仍待验收。冻结提案状态与历史Comments保留，批准不替代质量与交付证据。

### 2026-11-08 独立透明续作真实终态当前快照

本期真实alpha已用2/2，历史4加本期2达到谱系6/6；两张均因中央实心内面透底孔洞真实审核失败，透明合格0、C01仍缺。原请求failed、task为budget_exhausted、owner released、workflowEnded=true、unknown0，versions与supplementations均为空；旧ledger actual_calls:null保持。具体身份、两次全新隔离、参数及审核见[最终回执](evidence/intermediate-runtime/teal-dd1f00e7/runtime-final-receipt.json)与[运行审计](evidence/intermediate-runtime/teal-dd1f00e7/runtime-audit-receipt.json)；软件及零图片验证、两轮全新双轴门禁见[最终软件门禁](evidence/07-intermediate-software-gate.json)。新工作流与应用软件已实现并在原4325产品运行，入口审阅、批准及原请求接续见[真实入口](evidence/07-real-intermediate-entry.md)。

当前01/02/03/04/05/08/09/10共8项completed，06/07开放，任务总数10及A01至A13原文/编号保持。07原13/16不变，追加6/8按软件与真实适用证据满足；含实心内面保持的质量项失败、合格PNG独立版本/根C01补缺/装配/保存导出重开未验。下一步仅保留尚未满足的正向链与06最终组合，不再派发已耗尽范围，也不转移其他样本余量。

最终浏览器与原成果保护见[权威收尾报告](evidence/07-real-intermediate-closeout.md)及[独立最终核验](evidence/07-intermediate-final-verification.json)。真实Chrome的起始步骤及9个动作全部完成，completeness=complete、page-error0，历史面板核对本期2/2、历史4/4及谱系6后返回原画布保存；唯一打开专项revision98与磁盘一致、editorDirty=false。两次14份关键材料摘要和原终态经独立复核；2旧task/image/approval、17历史材料、4旧PNG及版本元数据、10旧画布对象和reward字节保持。各独立批准实际为原三图4/7、violet1/4、首后继3/3、本期2/2，合计10次；剩余额度不跨范围转移，原奖励预算独立。当前画布保存不代替合格补缺/装配/保存导出重开。

### 2026-11-09 迟到唤醒的原任务范围

02/05沿原唯一执行和中断恢复要求补齐限定状态GET、发送前与领取事务内权威核对；普通终态/unknown停止，已持久授权的零图片协调恢复/原返回保全仍按本次精确交付核对，不重开原业务或新增图片许可。软件红绿及100/100必要回归、原owner恢复3/3见[软件证据](evidence/02-terminal-wake-fix.md)，正式服务与原成果保护见[矩阵E22](evidence/06-acceptance-matrix.md#新增真实证据)。旧通知文件、摘要及原正文保留，宿主已接受排队不视为新执行许可。

任务总数10及8项completed保持，02/05历史验收和关闭记录保留，06/07开放。本次软件图片调用0，不改变本期alpha2/2、谱系6/6、两张质量fail和透明合格0；合格独立版本补齐根C01、装配及保存导出重开仍须实际正向证据。

当前文档同步集成`5d599c5`，[选择器修复](evidence/02-terminal-wake-review-fix.md)与[最终两轴复核](evidence/review-terminal-wake-final.md)已完成。[正式零图片验收](evidence/02-terminal-wake-real-validation.md)记录dd65f35/PID53156/4325、负向GET5/5、r2活跃主聊天单次领取与原生verified、后续GET停止，以及Chrome保存7动作/新环境重开6动作complete。完整工程revision98、31材料、三代任务/图片、奖励和两处已有修改均与基线一致，见[最终保护](evidence/02-terminal-wake-final-preservation.json)。原code完整性失败/取消及浏览器选择器失败按报告保留；本次不追加空闲自动唤醒或合格透明PNG验收，06/07未完成条件保持。

### 2026-11-09 单次合格补缺与专项验收完成

文档交付基线`6e2a002`，业务证据见集成`bf0e8420`的[真实收尾](evidence/07-real-alpha-single-closeout.md)。本次唯一alpha1/1、合格1、unknown0、owner released，独立版本`3b29625d-ff19-489e-aa08-e5656a7cab48`及补缺`d3181224-ac26-4192-9948-633315b1ff1a`保存；同一原PNG在工具返回、版本、导出与549文件完整备份中一致。四段实际预算1/1、3/3、2/2、1/1，谱系7/7；各独立批准实际原三图4/7、violet1/4、首后继3/3、上期2/2、本期1/1，共11次，余量不跨范围转移，旧ledger空字段保持。

根批次投影与明确装配实现`84d5558f`由`65053f41`独立整合；初审唯一P3经全新实施者`6b906306`修复并合入`1ff51266`，[最终fresh双轴](evidence/review-alpha-single-assembly-final.md)0/0。51项软件验证与48项适用复验有重叠，不相加。现产品PID52896加载`1ff51266`，地址4325；根批次2/2、普通文字3/3、当前页5层，同一计划两次实际采用只保留一个operation。实际整屏revise，视觉定稿待确认。

五个最终真实Chrome场景51步均complete（含5个起始步骤，即46个显式动作），page-error0。真实导出`66233285-dbb1-4e27-9d3d-3d9f9dbc8290`、6文件及manifest、549文件完整备份、5版本/5合格档案逐件核对；产品进程在原4325冷重开并由全新Chrome恢复revision108、相同版本/文字/谱系/revise后保存。原10对象、4旧元数据、3历史task/image、31材料、原奖励及两处已有修改保持。现01至10全部completed，当前实施与验收前沿为空；原奖励仍按自身暂停/未知及批准状态独立待续。

原direct、solid后继及上期alpha-only均为已结束历史范围。原13/16、6/8、旧未勾质量项和旧失败回执保留其当时事实；它们不再列为当前待执行样本。当前同类必需正向要求，由已批准单次续作的同一合格PNG及完整链逐项满足，不将旧失败图或根请求改成成功。

| 当前交付义务及历史对应项 | 本次实际满足方式与证据 |
| --- | --- |
| 原基础第5项：图级真实审核、提交与工程回流；原后继第8项：真实隔离、工具、审核和回流（A05/A06） | 唯一fresh none、最小完整包、唯一许可、同次原对象/PNG、原尺寸深浅底审核，实际1/1合格、unknown0、owner释放；[原生图片核验](evidence/07-alpha-single-native-image-verification.json)、[独立运行核对](evidence/07-alpha-single-runtime-verification.json)。 |
| 上期追加第6项的实心内面、边框及高光要求（A05/A06） | 旧两张质量fail保持；本次2172×724原PNG通过图级真实审核及四块1:1检查，[原像素审核](evidence/alpha-single-runtime/teal-eed547b7/edge-review-native-pixels.json)与[边缘复核](evidence/07-alpha-single-edge-verification.json)支持当前pass。 |
| 原后继第7项、上期追加第8项的独立版本与根C01补缺（A06/A09） | 版本3b29625d与补缺d3181224保存完整三代；当前成员qualified/error:null，根requestStatus failed及无binding保持，[当前投影](evidence/07-alpha-single-current-production-verification.json)及[最终装配](evidence/07-alpha-single-assembly-final-verification.json)。 |
| 普通文字、明确装配、整屏审核与重复收尾（A07/A08/A10） | 根批次组件2/2、文字3/3、2图片+3普通文字共5层；同一计划两次采用仅一个operation，原对象保持；实际整屏revise，符合素材合格与整屏待调整分别展示，[最终装配](evidence/07-alpha-single-assembly-final-verification.json)、[浏览器核对](evidence/07-alpha-single-browser-final-verification.json)。 |
| 保存、导出、冷重开、预算及文档一致性（A08/A09/A11/A12） | 原PNG、版本和四段预算1+3+2+1=7保持；导出6文件及manifest、完整备份549文件、5版本/5合格档案逐件匹配；产品进程+全新Chrome恢复revision108、磁盘一致，[导出](evidence/07-alpha-single-export-verification.json)、[备份](evidence/07-alpha-single-backup-files-verification.json)、[最终保存](evidence/07-alpha-single-final-saved-service.json)、[保护](evidence/07-alpha-single-final-preservation.json)。 |

真实宿主接入、空闲唤起、离开视图继续、宿主重开与原owner恢复，沿矩阵E1至E22中原适用证据保持；本次冷重开仅证明产品进程及全新Chrome，不追加新的Codex宿主重开结论。原图片级workflow区间重叠不外推为原生图片工具同时运行，violet历史边界参数限制保持。暂停、方向替换、未知及保存中断的故障保护按公开受控证据解释；本期实际图像未发生这些故障。
