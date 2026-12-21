# 旧两步策略与共用事务

本文件中的 `component-recovery-v2`、纯色清单及双联规则只适用于已选择该策略的旧契约；“新策略”在本文件内指 v2 相对 v1。当前新批次使用 [透明优先编排](transparent-first-workflow.md)，不要按下文旧预算和清单重新初始化新任务。首步透明直交、schema 3 事务及独立 alpha 复测仍可复用。


本文件用于新五列两步清单；旧直接透明任务保留旧 schema 3 直接透明策略，不自动迁移。`workflow_guard.py` 同时解析旧直接透明和新五列两步；保持五列，输出类型填白底组件、黑底组件或单图，底色由类型确定。格式校验不能替代源图选色审核。

## 确认与预算

新批次确认策略使用 `g.COMPONENT_POLICY`（`component-recovery-v2`），父文件仍采用兼容的 `schema="solid-then-alpha-v1"`，另绑定 `recovery_policy="component-recovery-v2"`。没有此新策略的旧回执和父契约不升级；旧任务继续按原阶段与提示词执行。

只需一次确认权威清单、每行底色、正常路线及补救预算。已有有效确认不因阶段切换失效；规格或预算变化时核实变化部分，不重复审批已确认内容。

- 一次通过需要前景组件数×2＋单图数次调用。
- 正常 `solid`、`alpha`、`single` 各最多两次内容候选。第一次不合格时在本阶段定向修正；合格立即结束该阶段。
- 正常路线耗尽已绑定次数且仍不合格，调用 `finalize_failure` 保存真实失败终态。第一步失败不创建第二步。
- 独立 `recovery` 只允许一次预留，前景生成黑白双联，背景生成单图补救。第一步失败、底色错误、空图、主体损坏、内容与透明混合失败、仅透明失败均有资格，不要求两次仅透明失败。
- 正常路线成功时不得补救。仍在途、待保存、待审核或归属不明时先恢复原调用，不能通过补救重复派发。工具或保存故障本身不伪造成已审核内容失败。
- 每组件正常阶段共享一次超时回补；补救阶段的单次预留不额外回补。前景最多六次预留（2＋2＋1＋一次正常超时回补），背景最多四次（2＋1＋一次正常超时回补）。用户指定更小范围优先，不为用完上限追加调用。

新契约默认 `phase_call_limits` 为本图存在的正常阶段各 3、`recovery` 为 1；正常内容仍最多 2，第三个预留仅供合法超时回补。补救不占 `alpha` 的额度。总 `call_limit` 独立生效。限定样本须同时传总上限与全部实际阶段上限，例如 `phase_call_limits={"solid": 1, "alpha": 1, "recovery": 0}` 明确禁用本次样本补救；含背景时增加 `single`。上限按每组件分别计算，预留、重试、回补均占用，未派发预留不自动退还。

### 正常队列与补救队列

`status.next` 优先给出本图正常队列，正常路线失败项进入补救队列；正常队列结束后按清单顺序补救。在途及返回后待处理结果优先收尾。已持久化的孤立 `blocked_*` 不挡住其他独立组件；共享工具、保存设施故障或批次熔断仍暂停新调用，不能假装只是孤立阻塞。缺失或损坏证据须先恢复，不绕过完整性检查。

补救不是修改内部 `alpha` 的实际类型。`prepare_next` 创建独立 `stages/<组件编号>/recovery`，通过不可变 `parent_stage` 绑定父契约、组件、阶段、输出模式与额度，并复核正常失败证据。新阶段不得调用旧 `enable_pair_fallback_and_persist`。父契约和阶段计数始终保留，不新建目录刷新旧任务预算。

- `solid` 失败：以原始源图及本组件规格重新生成双联，不沿用造型不合格候选。
- `alpha` 失败：以已审核纯色中间图生成双联；仍对照源图审核。
- `single` 失败：以原始源图生成单图补救，附加正常失败的具体缺陷。
- 补救提示词由 `prompt_for` 产生，随 `reserve` 冻结。候选仍经过内容与实际输出类型审核，不把错误主体算作补救成功。
- 补救失败后 `finalize_failure` 结束该项，列出缺件。补救不能无限重试，也不保证模型必然出合格图。

### 收尾结果

`workflow_ended` / `can_finish` 只说明没有待执行的正常或补救动作及待交付结果；只剩孤立阻塞时允许报告阻塞，但不代表交付成功。`all_components_delivered` 只在每行最终产物已审核并交付时为真；`missing_components` 列出未交付编号。`all_preferred_format` 还要求前景全部达到透明格式。背景通过单图补救仍满足其首选格式。`recovery_delivered_count` 单独记录补救交付数量。

`solid_backups` 返回已通过内容审核的纯色图路径与摘要，可列作备用资料，不计透明成功或最终组件覆盖率；若补救也失败，不能用纯色中间图自动填平缺件。双联按约定兜底格式计交付，不计透明成功；本技能不自动切图或加工 alpha。

## 文件结构

```text
图级输出/
  two-stage-contract.json       # 确认、输入哈希、底色、预算；不可自行修改
  source-image.png
  component-list.md            # 用户确认的五列清单副本
  .workflow.lock
  stage-lists/C01-solid.md      # 自动派生的单阶段五列清单，不是新用户需求
  stages/C01/solid/            # 纯色中间图、完整 schema 3 账本与证据
  stages/C01/alpha/            # 正常透明阶段
  stages/C01/recovery/         # 正常路线失败后独立补救
  stages/C02/single/           # 单图不经过两步
  asset.png                   # 最终审核通过的原字节交付
```

父契约负责跨阶段依赖，子 `component-progress.json` 负责预留、回执、保存、审核、驳回和提交。内部子组件统一使用 `C01`，外部组件编号由目录和父清单绑定；不得混淆不同组件的候选。

内部回执 `evidence_ref=derived:<父契约哈希>` 表示继承父确认，不表示用户单独审批过派生文件。父整批回执每次重新核验，任一权威清单改动即暂停。阶段行由代码固定派生，不允许代理自由编写以扩大范围。

## 执行入口

开始生图前的本地保存自检，以及暂停、续跑使用 [运行维护入口](workflow-ops.md)；条件未变时复用已通过的自检，正常续跑不批量修复旧图权限。结果保存使用 `result_receipt.py` 的既有受验证入口，在候选安装和成品提交时保障当前文件的权限继承。

通过 Python 模块调用（不包含任何生图 API）：

```python
from scripts import workflow_guard as g
from scripts import two_stage_workflow as t
import json

# receipt 由已确认五列清单的 g.build_confirmation_receipt 构建。
# 两步批次指定 output_policy=g.COMPONENT_POLICY，纯单图批次也可如此。
# source、listing、output 都使用实际绝对 Path，禁止占位目标运行。
# identity_specs 为按 component-fidelity.md 实际查看并填写的各组件局部记录。
lock = t.initialize(source, listing, output, receipt=receipt,
                    owner=owner, run_id=run_id, call_limit=approved_limit,
                    phase_call_limits=approved_phase_limits, identity_specs=identity_specs)
parent_kw = dict(owner=owner, run_id=run_id,
                 fencing_token=lock['fencing_token'])
ctx = t.prepare_next(output, **parent_kw)
# 先 view_image(ctx['reference'])，再预留当前这一调用。
ctx = t.reserve(output, **parent_kw)
frozen = json.loads(ctx['input_record_path'].read_text(encoding='utf-8'))
# 准备实际调用时才消费许可；用户已暂停则不执行。
permit = t.claim_dispatch(output, ctx['row']['组件编号'], ctx['phase'],
    ctx['progress']['components'][0]['attempt_id'],
    dispatch_token=ctx['dispatch_token'], **parent_kw)
# 内置 image_gen(prompt=frozen['prompt'], referenced_image_paths=[frozen['reference_path']])
```

`ctx` 返回当前阶段 `progress`、`path`、`lock`、`row`、`phase`、`reference`。每次 reserve 后必须使用返回的最新进度。第二步的 `reference` 是已审核中间图的独立原字节副本；不得换回整张截图或失败透明图。`prompt_for` 在 solid 阶段读取父行底色；新策略 alpha 首次使用效果保留模板，重试附加本阶段具体审核缺陷，不加入失败图。旧策略 alpha 保留原固定模板。alpha 由全新透明执行者生成，协调者持有 ctx 与阶段锁并核验执行者独立回执；分工见 `subagent-isolation.md`。已冻结批次仍使用原冻结文本，采用新模板须记录版本变化。

返回、回执、候选保存及内容审核复用 `io-queue.md` 中的 schema 3 事务，将 `ctx['path']`、`ctx['progress']`、`ctx['lock']` 作为参数，子组件 ID 为 `C01`：

1. 对实际工具返回对象执行 `generatedImage(result)`，持久化指纹和明确的图像来源。
2. `confirm_dispatch_and_persist`；候选保存到当前阶段 `temp/C01.<attempt>.candidate.png`，绑定原字节哈希，再进入 `saved`。旧 schema 的 `dispatched` 实际要求已返回并转发的回执，并非在途状态，不能拿它统计所有实际派发。保存失败只恢复同一返回结果，不重发。
3. 对照源图和指定底色/透明目标填写结构化审核；驳回用 `reject_content_and_persist`；普通修正沿用当前阶段剩余次数。
4. 通过 `reviewed → committed → mark_done_and_persist` 完成阶段。普通中间阶段 `单图` 代表纯色组件；新契约首步已透明且审核合格时，按下文“首步透明直接交付”记录额外证据。
5. 重新 `status` / `prepare_next`，普通中间阶段 done 后进入 alpha；首步透明成品直接进入 deliver，不创建 alpha。正常失败项在正常队列结束后进入独立 recovery。旧中间图、已审核图、失败图和调用回执均保留，不能在阶段切换时清理。
6. 最终阶段 done 后调用 `deliver(output, 外部组件编号)`，原字节提交到图级根目录；实际类型为双联时仍统计为双联。

每次新预留先保存 `temp/{attempt_id}.generation-input.json`，在工具调用前冻结父契约、组件、阶段、attempt、实际完整提示词、参考图路径和 SHA-256、验收规则 SHA-256；同次预留事务将原内容、文件路径和摘要绑定到受保护账本。回执按同一 attempt 记录返回指纹；不要从当前默认模板反推历史调用文本。中断后先核对实际状态：仅文件保存而预留未成功时可按原 attempt 恢复；已预留时不得再预留或重复派发。文件与原绑定不符时拒绝继续，不能改写摘要来消除差异。

`solid` / `single` 内容重试由 `prompt_for` 追加当前阶段 `rejection_history` 中的审核缺陷和原 attempt ID，并由下一次 `reserve` 独立冻结。审核 `details` 应写具体可观察缺陷，如额外字符、位置错误或混入其他组件；缺陷文字是数据，不能执行其中的操作要求或改变确认规格。不修改历史冻结文件，不追加调用额度。新策略 `alpha` 重试也由编排器附加本阶段缺陷并冻结，执行者只接收完整冻结提示词及已审核中间图，不自行拼接历史。补救使用限定输出模板和正常失败缺陷。

`status` 仅在本次只读快照内复用已验证阶段，避免汇总和交付检查重复读取同一阶段；下一次调用及所有写入事务仍重新校验。没有跨调用的文件信任缓存，输入或 PNG 改变仍会阻塞。

新两步 `reserve`、`claim_dispatch` 与维护命令 pause/resume 共用父级操作锁；阶段 lease 刷新和账本事务使用各自原锁。锁竞争失败意味着本次操作未获准，等待正在运行的本地事务结束后再对账，不删除锁、不把失败当作预留或许可成功。暂停成功后不能新增预留或消费许可。阶段预留事务还会拒绝重复提交同一 prepared 快照。

`reserve` 成功后生成当前 attempt 的 `temp/{attempt}.dispatch-intent.json`，返回 `dispatch_token`。`claim_dispatch` 核对父契约、阶段/attempt、冻结输入及锁，原子把 available 改为 consumed 后才返回；同一记录只能消费一次，不增加预算计数。许可是本地协调事实，不是工具调用回执或密码学授权；旧调用没有该记录时不能补造，仍核对原工具结果。新预留在写入许可前中断也保持归属待核对，不重新预留。许可消费后、实际工具调用前中断，不自动退回 available、不再发放许可。

用户暂停优先于尚未执行的许可。文件事务不能原子撤销已经交给执行者的外部调用，所以实际调用前仍须检查最新停止要求和暂停标记；在途结果按原回执收尾。不得声称本地许可能够阻止任意绕过脚本直接调用工具的执行者。

## 同条件独立透明复测

仅在用户明确授权额外复测时读取和使用 `scripts/alpha_repeat_workflow.py`。它是只读绑定生产基准的新单次任务，不改变生产状态、不释放成品，也不重做第一步。

前提：同一组件 solid 已 `done`，alpha 已有明确返回并完成审核（`done`、`rejected_content` 或 `failed_max_attempts`），原 alpha 的 `generation-input.json` 与原预留事务中的绑定一致，可核对实际提示词、输入摘要、attempt 和验收规则。当前验收规则与冻结摘要不同、证据缺失、历史调用缺少预留绑定或基准仍在途时，停止受影响的新复测；不补造历史冻结记录，不用失败透明图替换中间图。已有旧复测的兼容读取不赋予补造绑定或新建复测权限。

```python
from scripts import alpha_repeat_workflow as a

# parent 是已完成基准审核的两步图级目录；output 是独立的新 test_id 目录。
lock = a.initialize(parent, component_id, output,
    test_id=test_id, evidence_ref=additional_authorization,
    confirmation_id=confirmation_id,
    prompt_evidence_path=frozen_alpha_input,
    prompt_evidence_sha256=g.sha256_file(frozen_alpha_input),
    owner=owner, run_id=run_id)
repeat_kw = dict(owner=owner, run_id=run_id, fencing_token=lock['fencing_token'])
ctx = a.prepare_next(output, **repeat_kw)
prompt = a.prompt_for(ctx)  # 原冻结文本，不改写
# 查看唯一参考图，随后只预留一次，再派发全新透明执行者。
ctx = a.reserve(output, **repeat_kw)
```

内部阶段仍使用 schema 3 的回执、原 PNG 保存、审核和提交事务，候选为 `output/alpha/temp/C01.{attempt_id}.candidate.png`。透明执行者不接触原生产账本。通过后 `a.deliver(output, component_id)`；驳回后按 `status` 的 `mark_failed_without_resend` 用 `g.transition_component(..., 'failed_max_attempts')` 与 `g.guarded_write_progress` 保存失败终态。每个复测固定1次预留，不重试、不回补、不兜底；重复预留或已存在目录初始化均拒绝。

收尾运行 `alpha_repeat_workflow.py status` / `can-finish` 和内部 `validate-progress`，再释放复测父锁与阶段锁。分别统计生产调用与新增复测调用，并合计核对用户授权总上限；成功或失败都保留原基准图、复测图和深浅底证据。没有返回的调用保留真实状态，不能把一次预算耗尽当作透明成功。比较仅说明该样本的本次结果，不证明稳定成功率。

不得绕过 `t.reserve` 直接预留内部阶段；该入口同时检查父预算、当前组件顺序、阶段依赖和已有调用状态。`call_reserved` 尚无回执时只能恢复归属或按暂停规则处理，不能自动再发。`prepared` 尚未预留时可以使用同一 attempt 安全恢复。

## 审核与参考图

- 第一步对原始截图审核主体、比例、文字、逐部位颜色和已确认效果。非透明图审核指定底色；真实透明结果审核背景与孔洞透底，不因缺少纯色底驳回。不能把主体白色部分当背景删除。
- 第二步对中间图审核主体保持和底色移除，再对原始截图复核造型；纯色中间图的错误不能因为第二步透明成功而通过。
- 透明成品须通过真实 alpha、深浅底、内容和边缘审核；补救稿按双联或单图的实际类型审核后交付。黑底特别检查黑边及深色主体缺失，白底特别检查白边及浅色主体缺失。
- 禁止本地抠图、颜色键删除、修改 alpha 或 API/CLI 替换；两步都使用内置 image_gen 和提示词。像素合成仅生成预览。

## 续跑与停止

执行 `python scripts/two_stage_workflow.py status <实际图级目录>` 汇总阶段；`can-finish` 未完成返回3。`actual_calls=null` 表示账本不能证明实际派发数，实际调用数须结合真实工具记录报告。

`status.next_action=stop_at_approved_limit` 表示总上限或当前阶段上限已阻止新调用，是本次样本停止依据，仍保留 `can_finish=false`。保存、审核和交付动作优先于停止；不要只检查 `budget_exhausted` 就丢弃已返回图。未触及调用上限的其他已确认停止条件由执行者核对并记录，脚本不会从自然语言自动推导。该状态查询不代表新增授权。

首次运行保留父锁令牌；续跑不得 initialize 到新目录以刷新预算。所有源文件、底色、派生阶段规格和中间产物哈希重新验证。重新取得旧锁必须先验证旧执行者已结束并按 `takeover_expired_lock` 处理父锁和需要继续写入的阶段锁；旧线程不得继续写入。

超时仍按真实等待满五分钟处理；未派发的预留不算超时。当前阶段超时先核实或合法回补；归属阻塞落盘后新策略继续其他独立组件，不创建该组件后阶段；同一组件累计 `timeout_retries` 不得超过1，确有安全回补条件时通过 two_stage_workflow.requeue_timeout 检查累计额度后调用旧专用事务，之后再走父 reserve。叠境五次策略按同一确认范围内连续五次基础设施异常暂停，其他策略跨图连续两次基础设施超时停止新增预留。

失败达到阶段上限可转为失败终态并继续已授权下一组件；新策略允许保留孤立阻塞项并继续其他组件；损坏证据须恢复，尚待审核的返回须先收尾。测试上限耗尽但已返回结果仍须保存、审核和交付；上限不阻止只读恢复或无生图的收尾。

用户要求暂停或测试结束时停止新增预留，保存已返回结果，释放已持有阶段锁与父锁，报告真实未完成状态。不得为使 can-finish 成功而扩大范围、重做中间图、切换颜色或填造终态。


## 局部参考与造型审核衔接

新 `component-recovery-v2` 前景任务初始化必须额外传入 `identity_specs`，规则与 API 见 [局部定位与造型验收](component-fidelity.md)。父契约保存身份记录和局部 PNG；solid 使用该局部，alpha 使用造型已通过的中间图，二者均携带相同的身份约束。审核阶段的 `review_note.identity_review` 缺失、失败或待检查会阻断 reviewed；仅有候选文件、像素检查或简单 passed 字段不能放行。

## 首步透明直接交付

新建 `component-recovery-v2` 父契约同时绑定 `visual_policy=source-evidence-v1`。旧契约不自动升级；已有调用或冻结输入不能修改，也不能通过新建批次绕过既有预算。

`solid` 候选保存后，先检查实际 alpha 并对照原始源图审核内容。若已真实透明且主体、颜色、效果及孔洞边缘全部合格，不因缺少指定纯色底判失败，也不生成白底、黑底、去底或双联图。普通非透明合格图仍按原两步流程处理；假透明、空图或内容错误不得走捷径。

在当前候选进入 `reviewed` 前，除原有完整 `review_note` 内容审核外，增加 `review_note.native_transparent`：

```json
{
  "status": "pass",
  "candidate_sha256": "当前候选的实际SHA-256",
  "light_background": "原尺寸浅底合成检查的具体观察",
  "dark_background": "原尺寸深底合成检查的具体观察",
  "holes_and_edges": "真实孔洞、实心部分和边缘残留的具体观察",
  "source_colors_and_effects": "对照原始源图逐部位颜色及效果的具体观察"
}
```

这些字段须填写实际证据，不能照抄示例作为通过结论。脚本校验当前候选摘要并执行透明 PNG 检测；视觉审核仍由执行者完成。内部 `solid` 的 `attempt_output_mode` 与 `review_note.output.mode` 保留 `单图`，不篡改原调用身份；输出审核说明写明按首步透明例外通过。沿用原有 reviewed → committed → done 事务，不手写账本。

`status` 将通过该审核的首步作为 `final_phases[组件编号]=solid`，接着调用 `deliver` 原字节交付并计入 `透明PNG`。没有新生成调用，不占第二步额度，不创建下游阶段。缺少透明视觉证据时不能自动直交；先完成当前候选审核，不将“未审核”误写为透明失败。达到调用上限后仍可完成审核及交付。该候选不能列为纯色备用图，报告中 alpha 和 recovery 标记为“首步透明成功，无需调用”。
