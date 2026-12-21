# 透明优先编排

## 目标与依据

最终需要同时满足正确外观、完整边缘和真实透明；黑底、白底是处理中间状态。直接透明成功时只需一次生成，减少二次生成改变细节的机会；失败后将造型和去背景拆开。复杂光效、孔洞、浅色文字仍需逐件审核，不能凭输出参数或 RGBA 标签放行。

调用节省取决于实测成功率。在直接成功率为 p、回退恰好两次通过、忽略重试的简化条件下，平均每前景调用为 `1 + 2×(1−p)`；只有 p 大于一半时才少于固定两步。这个模型用于理解成本，不能替代样本证据或承诺实际成功率。既有两步成功不证明直接透明成功率；skill 更新的离线测试只证明调度和约束，不证明模型画质。

## 最终类型与路由

- 权威五列表只用 `透明PNG`／`单图`，成员、命名和拆分边界不因回退变化。
- 新回执策略为 `g.DIRECT_FIRST_POLICY`（`transparent-first-v3`），新非纯色类型回执默认采用该策略。父文件为 `two-stage-contract.json`，保留兼容外层 schema，新增 `routing_policy` 区分路线。
- 前景：`direct` → 成功则交付；真实审核失败则 `solid` → 造型和底色合格再 `alpha` → 成功交付。solid 若意外直接返回合格透明图，也可原字节直交。
- solid 耗尽则不创建 alpha；alpha 耗尽不回头生成 solid、不换底色、不双联替代透明交付。失败候选和已审核中间图留证，最终保留缺件。
- 单图保留原背景，沿用 single 内容最多 2 次及一次独立 single recovery。
- 用户停止、未审核、超时、保存故障或未知派发不触发质量回退；先恢复或阻塞当前事务。

## 回退底色选择

选色解决的是主体与待删除背景交界处的可分辨性。不能只统计主体平均颜色，也不能对整张截图取平均；截图场景不是该组件的边界。只依据已实际查看的原始局部、组件归属和已确认效果。印在不透明底板内部的文字与高光不直接接触背景，不应单独决定底色；独立字形、镂空边缘、轮廓外柔光才直接参与选色。

| 原图关键细节 | 优先底色 | 原因 |
| --- | --- | --- |
| 与背景相邻的独立白字、浅色细线、白花瓣、浅金外描边、亮光晕 | 黑 | 明亮边缘与背景分离，降低浅色细节被当背景删除的风险 |
| 与背景相邻的独立黑字、墨迹、深色细外描边、深色半透明阴影 | 白 | 保留深色边缘与阴影，降低融入黑底的风险 |
| 同时包含深浅边缘和效果 | 依据最难恢复的必要细节选择 | 优先保护细线、固定符号、孔洞边缘和柔光；大面积实心色块次之 |
| 原图不足以辨认边界、归属或真实效果 | 暂不猜测 | 保留待观察／具体阻塞，仅澄清影响结果的缺失信息 |

例如独立白色细字与外围浅金光晕通常选黑底；浅色不透明底板带细黑外描边通常选白底。例子仅在对应细节实际存在且归属本件时成立。复杂明暗混合半透明效果可能两种底色都不理想；选色不是质量保证，需记录所保护的细节和剩余风险。单张纯色合成图不能唯一确定未知前景颜色与透明度，生成式去背景仍可能改变细节，不能承诺无损抠回。

初始化时为每个前景填写 `fallback_specs[组件编号]`：

```python
{"background": "black", "reason": "独立白色字形及轮廓外浅金柔光需完整保留，黑底分离更清楚；另检查深色细节是否丢失"}
```

`background` 只接受 `black` 或 `white`，`reason` 写具体已观察部位。不可批量复制占位理由、根据功能名称套色、把失败 direct 图的错误配色作为依据，或通过改变主体颜色改善底色分离。该选择随父契约冻结；普通选色无需逐件用户确认。

solid 验收要对照源图，重点检查选择的底色是否吞没另一类细节、孔洞是否铺了同一纯色、是否误把 UI 邻接图形带入，以及是否新增背景纹理。失败须记录具体部位，在 solid 剩余额度内定向修正。切换底色会改变冻结输入，不允许自动改契约或追加尝试；确需改时先保留证据并核实新增规格和剩余额度。

alpha 在原尺寸深、浅底合成上检查主体内色、外轮廓、细字、真实孔洞、柔光及黑白残边，同时与原始局部和合格中间图比较。像素检测和视觉审核缺一不可。合成仅作预览，不改最终 PNG。

direct 同样执行上述透明与源图对照验收；实心主体透底、空图、伪棋盘格、孔洞错误、结构缺失或颜色改变都不能通过。共用 [失败清单](failure-checklist.md) 中内容、像素、边缘与证据要求，其固定两步／双联条款只适用于对应旧策略。新路线冻结本文件的验收策略摘要，旧路线仍冻结原失败清单摘要，不重写历史调用条件。

## 确认与预算

一次整批确认覆盖源图／清单、规格 revision、透明优先路线、选色规则和上限。已经有效确认的内容不因阶段切换重复询问；改变策略／清单或新增额度只核实变化部分。旧暂停任务不会因为修改 skill 自动恢复。

| 阶段 | 内容候选上限 | 每组件阶段预留上限 | 失败后 |
| --- | --- | --- | --- |
| direct | 1 | 2 | 已审核真实失败后转 solid |
| solid | 2 | 3 | 耗尽保留缺件，禁止 alpha |
| alpha | 2 | 3 | 耗尽保留缺件 |
| single | 2 | 3 | 转独立单图 recovery |
| 单图 recovery | 1 | 1 | 耗尽保留缺件 |

direct／solid／alpha 全程共享一次超时回补；前景总预留最多 6（1＋2＋2＋1），不能同时用满阶段预留上限。单图总预留最多 4（2＋1＋1）。预留未派发仍保留，不退额度、不算实际调用；超时只针对真正开始的工具等待。只有真实失败候选才计内容尝试。用户更小的总额度和阶段上限优先；合格立即停止当前阶段。

跨阶段已经用掉共享回补、当前阶段又超时时，`status.next_action=block_timeout_without_resend`；执行 `two_stage_workflow.finalize_timeout` 保存明确阻塞，不新增调用，然后继续独立组件。不能反复尝试已被预算拒绝的回补，也不伪造内容失败进入下一阶段。

全部直接通过的计划调用数为 `前景数＋单图数`；全部前景走一次合格回退而单图一次通过时为 `前景数×3＋单图数`。不得只展示最乐观数，也不得把上限当作必须执行数。

## 执行入口

```python
from scripts import workflow_guard as g, two_stage_workflow as t

# paths、revision、身份与选色记录均来自当前已核实输入和真实批量确认。
receipt = g.build_confirmation_receipt(
    all_list_entries, evidence_ref=user_confirmation_ref,
    output_policy=g.DIRECT_FIRST_POLICY)
lock = t.initialize(source, listing, output, receipt=receipt,
    owner=owner, run_id=run_id, identity_specs=identity_specs,
    fallback_specs=fallback_specs, call_limit=approved_call_limit,
    phase_call_limits=approved_phase_limits)
ctx = t.reserve(output, owner=owner, run_id=run_id,
    fencing_token=lock["fencing_token"])
```

前景默认阶段上限 `{"direct": 2, "solid": 3, "alpha": 3}`；有单图时增加 `single: 3, recovery: 1`。纯单图无需 fallback_specs。总上限与阶段上限均为预留限制；只测一次直接透明时可把总上限设为 1，阶段仍声明实际路线。失败后 `can_finish=false` 且预算停止是正确结果，不为制造完成而追加回退。

reserve 冻结完整提示词、参考 SHA、身份 SHA、验收规则 SHA、attempt 以及工具参数：direct／alpha 为 `transparent_background=true`，solid／single／recovery 为 false。读取 `ctx.input_record_path` 的实际记录，显式传入 `referenced_image_paths=[reference_path]` 和完整参数；不要自行拼接新提示词。当前工具缺少该参数时停止受影响派发并核对工具能力，不能静默省略已冻结条件。

实际派发前由唯一协调者消费 `claim_dispatch` 许可；每次 alpha 使用独立无历史执行者，输入包包含冻结工具参数。direct／solid 只引用原始局部，alpha 只引用已经造型审核通过的中间图。旧冻结契约没有 tool_options 字段时保持旧记录，不事后补写。

返回、保存、审核、提交沿用 [结果交接](result-handoff.md) 与 [阶段事务](io-queue.md)。`status.next_action=mark_failed_without_resend` 时调用 `finalize_failure`，无需新调用；pending_delivery 时调用 deliver。`max_content_attempts=2` 是旧 schema 3 的基础字段，新 direct 的实际内容上限由不可变父阶段收紧为 1，不改写该历史字段伪装兼容。

## 恢复与完成

父契约、source-image、component-list、局部参考及 `stages/<组件编号>/{direct|solid|alpha|single|recovery}` 账本均保留。`status` 与维护工具按 routing_policy 选择当前路线；旧策略继续原行为。暂停检查同时作用于 reserve 与 claim_dispatch，防止预留后被用户停止仍调用。

新路线冻结父级预留顺序，并由专用超时事务保留 `timeout_attempt_ids`；返回回执会结束连续基础设施超时，普通内容失败不会增加超时计数。按叠境五次策略，已登记的连接、断流、服务错误和超时合并计数，前四次跳过对应组件，连续第五次时熔断。其他契约图级连续两次明确超时时 `circuit_open=true`，reserve 和 claim_dispatch 均拒绝后续调用。跨图批次熔断仍由父协调者汇总，图级未熔断不能覆盖批次停止。普通 resume 不清零熔断；实际核对原调用并取得明确续跑指令后，使用 `workflow_ops.resume(..., circuit_reset_reason=具体依据)` 记录恢复位置，保留全部调用和超时历史。未知派发不按成功清零。

成功后原字节交付；汇报 direct 成功、经 solid→alpha 成功、单图、失败及阻塞，分别列出预留、返回记录和真实工具调用次数。已合格透明图无需为了统一路线重新生成。`can_finish`／`workflow_ended` 不等于全部交付，`all_components_delivered` 和 `all_preferred_format` 由实际最终文件与审核摘要决定。

离线对抗验证至少覆盖：假透明／空图不能通过、无审核不能回退、direct 成功不生成后续阶段、direct 失败不能重试无限循环、solid 不合格不能进入 alpha、alpha 失败不重新生成 solid、预算耗尽仍允许已有结果交付、暂停阻止派发、旧回执不得静默升级。真实生图对照只在用户另外授权的样本和额度内进行。
