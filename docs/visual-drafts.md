# 文字创作与整体视觉稿

## 操作入口

在 `http://127.0.0.1:4325/` 打开工程，点击“文字创作与视觉稿”。填写目标画布尺寸、页面功能内容及视觉要求，保存后审阅本次探索范围、实际调用上限和停止条件。尺寸、功能或视觉方向缺项时，面板具体列出待补充内容；已有图层的工程沿用当前画布尺寸。

“确认视觉稿范围与预算”保存明确批准，不自动提交消息。“提交 Codex 生成整体视觉稿”才发送冻结请求。预算来自实际用户的当前确认或可核对的既有聊天批准；代理流程验收记录不授权生图。既有聊天批准保存为 `authorizationSource: prior-chat-approval`，保留实际批准依据，不记作用户此刻在网页上的点击。

请求状态、实际执行权领取和候选结果分别记录。消息入队不表示工具已调用；一次执行权领取计入预算，确定失败和未知调用均占用该次额度。未知请求保留原记录，恢复和重开只查询，不自动重发。每次明确提交最多执行一次调用，取得返回后停止该次探索，修订须再次明确提交并有剩余额度。

候选以原始 PNG 预览，可点击“查看原始 PNG”检查完整图片。选择版本并明确确认后，工程把同一原字节登记为结构参考，记录候选、调用和原始返回来源。目标画布尺寸与 PNG 原始尺寸独立保存。“进入参考图与组件清单”预选确认的视觉依据，继续任务 07 的实际看图、五列清单、普通文字归属、范围、路线及组件预算确认。整体视觉稿不自动进入组件素材版本或画布图层。

修改候选时，选原版本、填写修订意见，并核对修订保留已批准的功能、尺寸和范围；原图作为明确文件参考。实质范围变化先更新需求和批准。输入改变后，旧候选和旧批准继续保留；迟到结果可以保存为候选，不能代替当前输入的确认。

在「界面设计」的「本次使用图片」「细节修改原图」「参考图片」和「修订依据的原始版本」列表中，悬停或用键盘聚焦图片选项即可在列表旁预览。「布局与风格建议」的结构参考和风格参考图，以及「素材与参考」中的参考用途设置，使用同样的选图操作。

点击图片行尾的「删除」后核对范围并确认。删除的图片可从「素材与参考 → 已删除素材」恢复。当前草稿使用的原图或参考图被删除时，已填写的修改意见、用途和范围继续保留，可重新选图或恢复原图。生成版本移出创作来源列表后，已放入画布的图层、任务记录及原 PNG 继续保留。

## 工程状态与原文件

`project.json` 的 `visualDrafts` 保存：

- `input`：页面、目标尺寸、功能、视觉要求及摘要。
- `approvals`：冻结输入、范围、独立预算、停止条件、实际确认者、用途、批准来源、依据及当前工具契约。
- `requests`：队列请求、状态、实际回执、结果和来源。回写凭据不落入工程。
- `attempts`：唯一调用标识、请求、批准、冻结参数、执行权领取时间、状态及候选归属。
- `candidates`：原 PNG 路径与摘要、原始返回 JSON 路径与摘要、实际返回字段指针、来源、原始尺寸及修订关系。
- `selection`：用户确认的候选、参考标识、当前输入摘要及目标画布尺寸。

每次请求在派发前建立独立目录 `visual-drafts/<attemptId>/`。`raw-result.json` 是该次同一完整工具返回对象的 JSON 保存；`original.png` 是从明确实际字段取得的原始 PNG 字节。保存不裁剪、缩放或重新编码，接收按摘要和完整 PNG 解码校验，拒绝把其他 attempt、工程、页面或路径的返回绑定到当前请求。

执行器从同一次工具返回提取宿主保存的原 PNG 路径、原图摘要和完整返回摘要。独立审核者查看宿主原 PNG。认证完成回写携带 `generatedReturn.template`，其中内联的 `image_url` 用空值占位，其余字段原样保留。叠境服务仅从允许的宿主生图目录读取实际返回标明的 PNG，恢复完整工具返回，核对两份 SHA-256，再保存原 JSON 与原 PNG。保存受阻时按原请求补存。

结构参考用于核对适用范围内的布局、尺寸、间距和层级。风格参考决定对应范围的配色、材质、图标画法、字形、明暗和背景密度。原截图或源版本提供功能、数值和状态。明确切换题材时，标题、角色、图标、关卡地块和背景按新题材重做，保留功能、数值和状态，并落实指定的文案替换。

修改风格、修改布局或指定风格参考的自动入画布请求冻结 `context.canvasReview`，包括底图、参考用途、图片摘要和本次审核项。返回后由独立审核者实际对照底图、参考图和同一次返回的 PNG。执行者在完成回写中转交 `result.canvasReview`，包括 `reviewerId`、`role:'independent-reviewer'`、`method:'actual-image-comparison'`、`inputDigest`、`candidateSha256`、`sourceSha256s` 和各项 `items`。每项记录 `status` 与实际观察 `evidence`。发现偏差时可附一条不超过 180 字的 `revisionInstruction`，写清目标、修正方式和保留约束。

选择「修改布局」时，审核核对调整后的控件关系、可读性和明确固定的约束。风格明显偏离所选参考、换题材时仍实质沿用旧题材、漏改指定文案或改变应保留的功能与数值，均阻止自动入画布。图标的底板、边框、材质或主要画法有实质改动即可通过，保留功能符号。可读小字的笔画和描边微差记为优化建议。点击、动画和未呈现的弹层留给交互验证。

`canvas-restyle-review-v3` 的审核项可返回 `advice`，关键项通过后按原批准自动放入画布，优化建议可带入修订。每个问题记录在最直接相关的检查项，跨项引用同一问题时共用 `issueKey`，返修优先保留硬性问题的修订指令。原始观察保留在结果页，已冻结请求沿用原审核要求。

保存与重开保留以上记录。服务重启后，消息桥内存中的专用回写凭据不从工程恢复；已保存请求和已领取额度继续阻止重复派发。此时先核对原聊天及保留的原结果，不创建新请求来掩盖中断。产品服务由主代理先保存工程、保留原目录与素材，再在同一 `4325` 地址更新；子代理仅运行不打开浏览器的独立临时端口测试。

## 当前工具契约

一键生图、分步生图、细节修订和批量界面生图共用同一实际请求组装流程。每个新请求的 `parameters.prompt` 末尾追加一份默认成品感规则，补充图标辨识度、光照、材质、视觉层级和阅读空间。规则服从本次创作要求和选定参考，无参考图时也生效，局部修订只应用于指定目标或圈选区域。已冻结请求沿用当时保存的参数。

现有独立逐项核对要求记录实际显示尺寸下的图标辨识度、光效层级和材质一致性，发现问题时记录具体位置与原因。手动逐项审核可将对应观察记录在「美术的实际观察」。

冻结的 `image_gen.imagegen` 参数仅使用当前会话实际暴露字段：`prompt`、`referenced_image_paths`、`num_last_images_to_include`、`transparent_background`。两个参考机制互斥。新图省略两种参考；修订使用已保存候选的明确绝对文件路径；整体视觉稿使用 `transparent_background: false`。画布宽高只写入提示词，不伪造模型或尺寸参数。

返回结构记录为 `unknown`。接收端使用执行者从实际完整对象中确定的 JSON Pointer；不假定历史 `image_url` 或 `output_hint` 字段。支持完整 PNG data URL、PNG base64 字段，或工具原返回中实际存在且本机可读取的绝对 PNG 路径。JSON Pointer 使用标准 `/` 分段和 `~0`、`~1` 转义。

## 一次实际调用协议

请求命名空间为 `/api/visual-codex`，沿用同一绑定聊天、页面连接凭据和每个请求专用的认证回写。编辑器提交的 context 包含工程、页面、输入与批准标识；服务补充 `attemptId`、`requestDigest`、`parameters`、`toolContract`、批准快照及 `storage` 唯一路径。

实际执行者先向信封的 `callback.url` 发送 JSON，带 `Authorization: Bearer <该请求凭据>`。请求和目标聊天标识原样取自信封：

```json
{
  "requestId": "信封原请求标识",
  "targetThreadId": "信封原目标聊天",
  "status": "running",
  "result": {
    "operation": "claim-dispatch",
    "attemptId": "context.attemptId",
    "inputDigest": "context.inputDigest",
    "parameters": "此处使用 context.parameters 的完整对象"
  }
}
```

只有该次 POST 的直接 HTTP 200 响应中 `application.dispatchGranted === true`，才执行一次严格等于冻结 `parameters` 的内置调用。重复领取返回 `dispatchGranted: false`。GET 记录、消息重放及丢失的回执不能作为再次调用依据；未知时停止并核对。

取得返回后，执行者展示同一个结果，按冻结的 `context.storage.returnProtocol` 取得原图与完整 JSON 的回写摘要。`native-png-return-v1` 通过认证完成回写交给叠境服务落盘。已归档的历史请求继续通过原 JSON 路径与摘要核对同一返回。

按实际对象找到 PNG 后，完成回写：

```json
{
  "requestId": "信封原请求标识",
  "targetThreadId": "信封原目标聊天",
  "status": "completed",
  "response": "本次实际执行说明",
  "source": {
    "host": "实际宿主",
    "interface": "codex queue + authenticated HTTP callback",
    "responseId": "实际回复标识"
  },
  "result": {
    "projectId": "context.projectId",
    "pageId": "context.pageId",
    "inputDigest": "context.inputDigest",
    "requestDigest": "context.requestDigest",
    "attemptId": "context.attemptId",
    "rawResultPath": "context.storage.rawResultPath",
    "rawResultSha256": "完整原 JSON 文件字节 SHA-256",
    "png": {
      "pointer": "/实际原对象中的字段路径",
      "encoding": "data-url",
      "sha256": "原始 PNG 字节 SHA-256"
    }
  }
}
```

`encoding` 也可为 `base64` 或 `path`，须与指针实际值一致。完整 JSON 以文件读取，不塞入回写请求；JSON 文件上限 80 MB，单 PNG 上限 25 MB，沿用工程可解码 PNG 尺寸限制。接收不扫描共享目录，不猜测归属。完成回写后 `application.status: applied` 表示候选已保存，仍需用户实际查看确认。

确定失败回写 `status: failed` 及实际 `error`；返回待核实回写 `status: unknown` 及核对原因。归属、摘要、字段指针或保存错误不会授予新调用；修复同一返回的保存和认证回写。相同完成回写只应用一次。

## 验证状态

新增公共 HTTP 工程行为及真实面板脚本测试覆盖缺项、独立授权、既有批准来源、请求去重、一次执行握手、参数冻结、未知结构、原字节保存、候选查看选择、清单衔接、修订版本、预算、迟到保护及重启防重发。外部队列和图片仅为明确标记的受控边界替身。

同步 `integration/layerscene` 的 `ffa7efd` 后，`node --test` 52 项全部通过，包含本票新增 7 项；相关 JavaScript 语法及差异空白检查通过。

### 真实暖色木质奖励展示样本

2026-10-31，统一页面 `http://127.0.0.1:4325/` 在工程 `d3ba385f-f495-4979-9cc4-176c847df3a2`、页面 `386f710b-a674-4e0a-aadf-a4257c47c15c` 提交请求 `a8c1bfae-03c1-4ac7-802c-7ebac51c271a`，attempt `67f53956-0663-4064-b9c4-15200f2d520e`。批准 `f70519b7-98d4-4ce8-b5fe-23f2510008b5` 复用用户既有的一次整体视觉稿授权，输入摘要 `77433ff2205804f2504c410b44615644bd0cdb09392d7431e99d2b610215c592`，请求摘要 `844941e1f05e1037f2b29f7afba24d7633c18b85df138f9754744dea31f5f3db`。

- 实际处理仍在绑定聊天 `01a18b5e-80fa-7bb1-8a3f-2d5ebe268797`，宿主 `local`，处理回合 `01a19090-a985-78b0-88b9-408518bd6f54`。一次领取执行权的直接响应为 HTTP 200、`dispatchGranted: true`；内置 `image_gen.imagegen` 严格使用冻结的 `context.parameters` 调用一次，约 19.3 秒取得返回，并通过 `generatedImage` 展示同一个完整对象。已调用 1/1，剩余 0 次，取得该返回后停止探索。
- 实际返回包含 `image_url` 与 `output_hint`。完整原 JSON 为 2,431,014 字节，通过 82 个有界 Node REPL 分片保全；`fs.link` 在 E: 返回 `EPERM` 后，使用 `copyFile(COPYFILE_EXCL)` 拒绝覆盖地安装同一对象。保存失败未触发新的生图调用。
- 原文件目录为 `E:/LayerScene/.runtime/editor-projects/d3ba385f-f495-4979-9cc4-176c847df3a2/visual-drafts/67f53956-0663-4064-b9c4-15200f2d520e/`。`raw-result.json` 的 SHA-256 与独立 Python 核对得到的原对象指纹均为 `3abb4ddd976fe741c357e1a55b92ab70c8328c5dfc1b1cc68b89c5f717ee0035`。
- PNG 来自实际字段 `/image_url`，编码 `data-url`，原始尺寸 1254 × 1254，1,822,803 字节，SHA-256 为 `2e65f2397f2447eb7e39f9d6361f2711ea05a4d308ee8627d82e9281fd9715eb`。服务保存的 `original.png` 与工具明确返回的 `C:/Users/Administrator/.codex/generated_images/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/exec-576d64d2-a39c-411d-811b-fbe130ab7721.png` 逐字节一致，工具原文件保留。独立核对记录见 `C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/visual-draft-67f53956-verification.json`。
- 完成认证回写返回 HTTP 200，`status: completed`、`application.status: applied`，候选为 `594f124c-64a3-4c79-bf4c-d0e8830dad39`。实际页面显示候选版本 1、原始 1254 × 1254 与目标 512 × 512；刷新后图片加载成功，`naturalSize` 为 1254 × 1254，预算仍显示已领取 1、剩余 0。
- 用户已实际查看并采用版本 1。统一页面确认候选后登记结构参考 `04b5e233-5ea2-4a7a-a139-3d9f84acdedb`，与原 PNG 字节摘要一致；目标保持 512×512。当前采用的实际范围包含庭院背景、带双孔及绳索的木牌和独立金黄领取底板。
- 实际清单请求 `13d54630-37a5-4d2f-8ae0-232d9918d642`，处理回合 `01a190c3-dd7d-77e1-a3f9-522043ba22e0`，对冻结参考实际 `view_image` 并核对摘要；认证回写 HTTP 200、`completed`/`applied`。清单版本 1 摘要 `28b9a7ee55807230028d397e410805b28a0689b291a8a58ddb6a90c880f1492f`，三件图片和三项独立普通文字，权威五列表、源图系列和件数校验均通过。背景遮挡区以同图暖色光照和虚化绿景有限衔接，绳索保持可见顶边截面，普通文字及所属效果从底板排除。
- 规划确认 `514f57ae-ad70-406f-bd02-b716f37826b0` 为代理验收、验收用途、C01–C03、`list-only`、上限 0，不授权组件生产。页面刷新重开后视觉稿确认、原图自然尺寸、文字输入、预算、清单与确认状态保留，可返回画布。任务 08 已完成真实生成与清单衔接，任务 09 继续处理组件制作预算及真实单件验收。
