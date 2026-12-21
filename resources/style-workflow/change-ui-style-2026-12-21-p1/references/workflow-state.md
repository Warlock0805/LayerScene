# 批次状态、调用恢复与交付门禁

新图片批次默认使用 schema-5。`ui-style-job.json` 是唯一权威；`summary`、`ready` 和交接内容都读取它。脚本只管理本地证据，不提交生图、不选择模型、不检查画面语义。调用者仍须实际看图并遵守用户与工具规则。

## 兼容与目录

- schema 1–4 继续按原格式读取和操作，不在加载、检查或续跑时自动迁移。旧版新晋级仍使用 schema-6 验证；已验收的旧证据继续按原规则校验。`init --schema-version 4` 仅供明确需要旧流程的兼容场景，不具备新台账门禁。
- 新流程不导入、推测或重置旧批次的调用历史。若要迁移正在执行的旧批次，先明确历史预算、未返回调用和新输出位置，再制定迁移；本工具没有自动迁移命令。不能把同一任务重新 `init` 当作获得新额度。
- 递归输入使用 `init --recursive`；`--stem` 保留参数名，但值是相对源图根目录、不含扩展名的 ID，例如 `目录甲/页面`。提示词与正式产物保持同样目录结构，跨目录 `--base-stem 目录甲/页面` 不依赖文件名唯一性。
- 共同源图根必须在用户授权范围内。自动排除配置的提示词、候选、正式目录；其他备份或辅助图片目录用重复的 `--exclude-dir` 排除。相同目录中同 stem 不同扩展名仍拒绝，避免正式 PNG 冲突。
- 不支持跨独立清单引用底图；新批次以共同源图根的一份递归清单表达跨目录依赖。不得为了兼容旧独立清单伪造 `accepted`。schema-5 暂不支持跨电脑 `rebase`，会在改文件前拒绝；旧版能力保留。

## 初始化与预算

```text
python scripts/ui_style_job.py init --source-dir <已授权的源图根> --recursive --manifest <清单> --style-ref <参考图> --candidate-dir <候选目录> --output-dir <正式目录> --decision delivery=image --decision target=keep --decision layout=in_place --decision language=original --decision style=<已确认风格>
```

默认每页每个需求版本最多 3 次 AI 提交。用户已指定整批额度时增加 `--batch-limit N --budget-note <用户授权原意>`，单页上限用 `--page-limit N`；批次和单页上限同时适用，较先耗尽者阻止新调用。整批授权记录一次，不逐页索取同一授权。

`begin` 保守计入一次额度，包括尚未确认是否真正提交的预登记；结果未知时不退回额度。明确工具失败的重试也计数。复制与获准确定性操作记录在台账但不消耗 AI 调用额度。`new-version --stem <ID> --version <新版本> --limit N --authorization <新的返工授权>` 只设置该页新版本额度，保留所有历史失败和批次累计。提示词改写、`reopen`、新回合不会重置。

- 把误画的按钮文字、进度比例或内部结构修回已登记规格，属于**同一版本的纠错**，继续计入当前版本。
- 用户明确变更目标角色身份、布局或风格等验收目标并要求据此返工时，登记**新的返工版本**，记录具体变更和授权。保留历史调用，按 `new-version` 的既有版本预算与批次上限执行。

用户明确追加批次预算后，用 `budget <清单> --batch-limit <新的累计总上限> --authorization <授权>` 一次更新整批上限；历史用量与变更记录保留，不把新增额度误写为零起点。若用户授权在批次内灵活分配重试，可一次设置相应单页上限，不逐页重复询问。

## 调用计划

每次只处理一页。`begin --stem <ID> --plan <计划.json>` 校验并分配唯一 ID，保存输入文件哈希、提示词全文、规格、需求版本、次数与计划快照，返回后再调用对应工具。计划示例：

```json
{
  "route": "semantic_repair",
  "method": "full_canvas_edit",
  "tool": "image_gen",
  "edit_object": "<真实候选或已验收底图绝对路径>",
  "scope": "只修改目标按钮的领取文字和禁用状态",
  "base_compatibility": "已对照目标原图，未变化的资源、按钮数量和下层状态一致"
}
```

这里的占位值只用于说明格式，执行时必须替换成真实路径和实际观察。内容依据固定绑定本页源图，风格依据固定绑定批次参考；底图绑定真实依赖。唯一编辑对象必须明确，图片顺序由调用者按计划传入工具；脚本无法观察外部调用是否确实使用这些输入。

| route | method | 使用条件 |
|---|---|---|
| `first_redraw` | `full_screen_generate` | 首次重绘当前层 |
| `family_extension` | `full_canvas_edit` | 已验收同族底图，未变化状态已匹配 |
| `semantic_repair` | `full_canvas_edit` | 明确文案、数字、品质、红点、状态或角色身份的修订 |
| `geometric_fix` | `full_canvas_edit` 或 `deterministic_geometry` | 精确几何缺陷；选择当前可行且获准的方法 |
| `exact_copy` | `exact_copy` | 用户明确要求原样复制的定稿，通常用 `copy-final` |

非 AI 方法必须写 `authorization` 与 `tool_rule`；确定性几何还要写 `operation`，并在页面规格登记原画布变化区域。没有授权或当前工具禁止该处理就受阻。该登记不提供图像编辑能力，也不许可绕过工具限制。`tool` 应包含实际工具及已明确的模型路线，变更时记录授权；不虚构不可用模型参数。

失败审查记录稳定的 `defect` ID，不能通过重命名同一缺陷规避历史：

```text
python scripts/ui_style_job.py review <清单> --call-id <ID> --defect <稳定缺陷ID> --outcome no_improvement --note <实际观察>
```

`outcome` 可为 `improved`、`no_improvement`、`regression`。连续两次同缺陷无改善，或连续两次修复引入回归，必须止损。下一计划需要 `diagnosis`、`substantive_change`，并实际改变编辑输入哈希、登记的原画布区域/成品尺寸或方法。提示词、`scope` 和 `operation` 的自由文字不参与实质变化签名，不能靠换同义词解锁。脚本无法判断诊断是否合理，调用者须核实；无可行改变用 `mark --status blocked --reason <限制>`。

## 返回与中断恢复

```text
python scripts/ui_style_job.py return-result <清单> --call-id <ID> --result <工具返回的本地图片> [--handle <实际句柄>]
python scripts/ui_style_job.py recover <清单> --call-id <ID> [--result <找回的结果>] [--handle <实际句柄>]
```

- 原始结果保存到 `candidate/calls/<ID>/raw.png`，归属于唯一调用；不覆盖不同字节的结果，不等整批结束再记账。编码是否真正为 PNG 在验收时检查，不能用扩展名伪装格式。
- 若原始文件已保存但清单登记前中断，`recover` 从预分配路径找回；重复恢复同一结果是幂等操作，不退回已完成的审查状态。
- 工具句柄初始可为 `null`；实际获得才补记。不要求调用前提供工具尚未返回的信息。
- 已返回但后来标记受阻的调用仍阻止再次提交。确认可以继续原审查时，用 `recover --note <解除阻塞的证据>` 恢复其待审/清单待同步状态；不会把已有结果当成一次新调用。
- 无本地结果时，先用实际工具能力恢复或核实原调用；`recover` 不会查询外部工具，也不会生图。核实失败或确实无法恢复时使用 `--resolution failed|unrecoverable --note <证据>`。旧 pending、未收到消息或超时本身不能证明原调用没有执行。
- 输入已变化时仍允许保全结果，但记录为受阻，不能跳过后续输入哈希检查。旧调用迟到且已有更新调用时，仍保存到旧调用的专属路径并记录 `historical_return`；不覆盖当前调用、状态或候选，也不自动晋级历史候选。

## 审查、清单和正式晋级

`verify_ui_output.py` 对 schema-5 输出 schema-7 报告；它记录文件检查和已完成的人工观察，不能代替看图。确认内容、风格与未变化区域后：

所有局部编辑报告的 `--base` 必须是本次调用的唯一 `edit_object`，`--region` 必须与登记的原画布变化区域完全一致；同族依赖底图另由调用快照绑定。`full_canvas_edit` 的尺寸检查与候选视觉观察分别记录，见 [输出规格预检](output-contract.md)。不能把审查区域扩大为整屏绕过保护。确定性几何还要求 `pixel_policy=exact`、零容差、区域外零变化；比较包含 alpha，透明度变化不能漏检。

```text
python scripts/ui_style_job.py review <清单> --call-id <ID> --verification <schema-7报告>
python scripts/ui_style_job.py sync-components <清单> --stem <页面ID> --file <组件清单.json>
python scripts/ui_style_job.py mark <清单> --stem <页面ID> --status accepted --promote-from <当前调用raw.png> --verification <已登记报告>
```

组件清单结构：

```json
{
  "schema_version": 1,
  "item_id": "<页面相对ID>",
  "image_sha256": "<当前候选哈希>",
  "source_sha256": "<源图哈希>",
  "spec_sha256": "<规格规范JSON哈希>",
  "coordinate_space": "source",
  "canvas_size": [100, 200],
  "components": [
    {"id": "C01", "name": "操作入口", "role": "button", "state": "已领取", "bounds": [10, 20, 30, 40]}
  ],
  "review_note": "<实际对照候选同步的观察>"
}
```

尺寸和坐标均为格式示例，不能复制到实际页面。哈希使用脚本的 `sha256` / `canonical_json_sha256` 同一算法。每行必需稳定 `id`、`name`、`role`；`bounds` 可选，提供时必须为原画布范围。文字、数字、品质、红点、状态、组件数量等按实际内容记录，不存在的字段不凭空补全。脚本检查绑定、结构、重复 ID 和坐标范围；人工检查清单是否完整且与画面一致。

清单存为当前候选同名 `.components.json`，晋级后为正式图片同名文件。与既有 Markdown 清单共存时，项目可保留阅读版，但统计与晋级以绑定当前图片的结构化清单为准。旧版批次不会被自动转换。

图片通过但清单缺失或过期时，状态保持 `components_pending`，完成数不增加；清单齐备后 `ready` 显示 `promote`。源图、底图、提示词、规格、参考、需求版本或布局契约变化都会阻止旧报告晋级。通过的底图返修必须 `reopen --cascade`，图和清单一并归档，下游证据失效；已有调用次数保留。

`--reuse-review <旧报告>` 只在候选字节、源图、提示词、规格、布局契约、参考与底图等都未变化时复用人工观察，避免复制长审查文字。任何改图仍须重新看图，不靠旧报告推断正确。

## 原样复制

```text
python scripts/ui_style_job.py copy-final <清单> --stem <页面ID> --source <获准定稿PNG> --authorization <原样复制授权> --review-note <目标原状态一致的观察>
```

先检查真实 PNG，再逐字节保存候选并生成源/目标哈希报告，状态进入 `components_pending`。随后同步清单和正式晋级；晋级完成才作为底图。复制保留原 `kind`，来源是 `exact_copy`，不伪装成 AI。需要格式或尺寸转换的文件不属于原样复制，必须另行明确路线。

## 状态和统计

| 状态 | 含义与下一步 |
|---|---|
| `pending` / `prompt_ready` | 补齐规格和提示词后选路线 |
| `generating` | 已登记且可能在途；先核实原调用 |
| `returned` | 原始结果已保存，等待看图 |
| `needs_repair` | 明确缺陷；检查止损与预算 |
| `components_pending` | 图片通过，等待清单或正式晋级 |
| `accepted` | 图片、组件清单、证据共同满足门禁 |
| `blocked` | 有具体限制；不冒充成功 |

`summary` 同时输出状态计数、调用计数、额度和 `handoff` 页面明细。进度与交接都从这次输出生成；如 `check` 失败，不能沿用旧完成数宣称当前成功。`can-finish --require-all-accepted` 检查全部成功；普通终态检查可能包含失败或受阻，须分别说明。
