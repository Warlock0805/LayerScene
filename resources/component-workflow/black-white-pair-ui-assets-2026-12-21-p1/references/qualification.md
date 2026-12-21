# 合格投影与验收版本

新建契约默认 acceptance_profile=standalone-components-v1。每件已通过实际单件阶段审核、正式 PNG 原字节与回执摘要一致、满足实际输出格式，即计 qualified；没有第二次区域组合或模型 qualify。缺配套件只影响全批缺件统计，不影响当前单件。

delivery_qualification.project 是画廊、图级汇总和批次快照的共同入口。旧契约无新版本时仍使用 delivery-qualification-v1 历史规则；原 done、已结束和最终合格是不同事实。旧记录不会因安装 skill 被自动重算。

## 旧图显式采用新口径

使用 plan-acceptance 查看正式件、候选、归档和旧结论，再 adopt-acceptance。详见 [迁移与恢复](standalone-migration.md)。新记录 standalone-acceptance.json 绑定原契约、组件范围与已有用户授权证据；保留 delivery-qualification.json 原字节。已有授权已经明确覆盖口径变化时直接引用，不重复询问。

迁移本身不宣布任何旧件合格。已有充分单件观察可按新字段引用；缺少观察实际补审。旧组合失败不能在原历史中改称不适用，而是保留原结论、追加新版本单件结论。候选/归档仍须走原交付和受保护恢复规则，不能只改索引。

review-standalone 请求含 output、owner、run_id、fencing_token、previous_sha256 与 events。每个 event：

- policy：standalone-components-v1；component_id、artifact_sha256、source_sha256、identity_sha256 绑定本图、本件和冻结身份（单图无身份时为 null）。
- reviewer、verdict=pass/fail/pending，以及 evidence 文件绑定数组（每项 path、sha256）。
- checks 固定为 subject_style、internal_geometry、colors_material、details_orientation、completeness_exclusions；前景另有 light_background、dark_background、holes_edges。
- 每项仅 observed/status。观察须具体，状态为 pass/fail/pending。总评必须与所有状态一致，程序不会代判图片。

internal_geometry 按 [单件审核的相似度与可用性](component-fidelity.md#相似度与可用性) 检查主体主要比例、关键结构连接、边框及内孔；不检查界面位置、配套间距、原像素大小或画布留白。透明检查仍拒绝假棋盘格、可见残底、错误孔洞、误删填充和不应有的效果。

记录只追加，写入采用 CAS；候选、原图、身份或证据改变会阻止沿用旧通过。用户更改验收只改变该版本及其观察，不改变 generation_revision、预算、生成参数或原 PNG。原始新契约通常无需手工复核文件；发现新的质量问题或明确要求补审时，可建立该记录追加真实结论。

## 授权复用与本地派生

已有正式阶段交付继续使用原入口。候选原字节复用或用户明确授权的本地派生，可以使用现有 `review-standalone` 追加交付事件，不另建生成账本或伪造阶段成功。该入口只登记已存在的产物，不制作、复制、覆盖或删除图片，也不授予本地编辑权限。

先引用覆盖当前方法、组件、补全约定与交付位置的有效用户授权；按该授权制作或复制到独立成品位置。保留原PNG及全部来源。完成真实单件检查后，使用本图原锁和 CAS；没有 standalone-acceptance.json 时先按已有有效授权 adopt-acceptance。仅安装新版不会迁移旧记录。

在原完整 event 中增加 `delivery`：

- `method`：`raw_reuse` 或 `local_derived`。
- `artifact`：实际交付PNG的 path/sha256；文件名须与本组件英文名一致，摘要等于 event.artifact_sha256。
- `authorization`：有效授权证据的 path/sha256。程序校验文件绑定，执行者仍须核实其确实覆盖本次行为。
- `specification`：正式修订说明的 path/sha256，记录直接观察、近似、补全约定、制作方法和验收依据。规格或输出类型变化仍先走相应显式修订，本字段不改冻结契约。
- `sources`：非空 path/sha256 数组，绑定具体原候选、参考或派生来源。raw_reuse 成品必须与其中原PNG字节相同；local_derived 成品路径不能覆盖任何来源。

原有全部内容检查、透明检查、源图与身份绑定仍必需；程序只验证证据、格式与结论一致性，不代替看图。再审或撤回时沿用 delivery 元数据追加 pass/fail/pending 事件，不覆盖旧审核。路径或证据失效时不沿用通过。

统一合格投影读取最新有效事件，返回成品路径和 production_method；additional_deliveries 单列尚未在旧生成阶段 done 的补充交付数，不与该阶段交付重复计数。旧生成 done、can_finish、预留及未知调用原样保留。因此“当前组件有合格成品”与“旧生成调用仍未知”可以同时成立。登记后该组件的旧路线禁止自动新增预留或消费派发许可，迟到返回仍按原 attempt 保存和核对。此入口不跳过或重排旧生成队列；其余独立图继续，重新生成需另行明确修订，不能删除交付记录恢复额度。

## 旧格式兼容

旧 qualify 仅适用于尚未采用新验收的契约。event 仍包含 component_id、artifact_sha256、verdict、composition、reviewer、observed、evidence、qa。composition 为 pass/fail 时必须绑定实际 composition-qa-v1 及输入/预览；pending/not_applicable 的 qa 为 null。已有组合结论的同一 PNG 不允许在旧版本中改写成 not_applicable。相关工具见 [旧组合规则](legacy-composition.md)。
