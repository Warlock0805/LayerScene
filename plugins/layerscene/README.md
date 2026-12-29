# 叠境 Codex 插件

## 升级与注册验收

Windows x64 用户首次安装请使用单文件安装器，手动安装市场 ZIP 或恢复旧来源也请参阅[安装与恢复说明](../../docs/plugin-install-windows.md)。从 0.1.30 起，Windows x64 正式版支持在聊天中发送「检查 @叠境 更新」「帮我更新 @叠境」和「查询 @叠境 更新进度」。旧版首次升级从「更多 → 关于叠境」检查正式版本或手动选包。维护者参阅[构建与签名](../../docs/plugin-market-build.md)。

下面的命令用于从开发仓库升级本机插件。首次接入开发仓库时先[注册仓库来源](#首次安装)。

```powershell
npm run plugin:upgrade
```

命令按仓库插件版本在 `.runtime/codex-plugin-release/<版本>/plugins` 准备本地发布源。通过版本、工具、参数、可见范围、面板地址和运行文件校验后，自动备份当前安装和来源记录，通过 Codex CLI 切换 `layerscene-local`、安装新版并复查实际缓存和来源。重复运行会跳过已经匹配的步骤。同版本目录发生冲突时保留原文件，请核对版本后再试。

切换或安装失败时，命令尝试恢复原来源。若缓存已变化，只有原来源与备份逐文件一致时才从原来源重装。恢复未完成时按错误提示核对原来源和 `.runtime/codex-plugin-backups/` 中的备份。

聊天由 Codex 加载。升级后重新打开目标聊天，可让 Codex「读取当前会话实际公开的叠境工具名称，传给 npm run plugin:verify，核对升级结果」。该命令从标准输入读取 JSON 字符串数组，接受 `mcp__layerscene__layerscene_…` 或 `layerscene_…` 格式。只传当前聊天的叠境工具名，保留宿主返回的实际集合。程序自动排除 MCP 清单中仅供面板调用的工具。

日常只读检查使用 `npm run plugin:check`，可独立核对仓库、发布源和本机安装。聊天清单由 Codex 宿主提供，单独执行本机检查会显示聊天待核对。工具名核对通过后，还需检查变更的参数。若宿主把嵌套类型显示为 `unknown`，用 `layerscene_component_observation` 的 `action=probe` 传入合成样本，并核对单件与批量制作目标中的 `productionListSha256` 和 `productionPlanDigest`。参见[实际聊天核验记录](../../.scratch/component-states-and-plugin-delivery/evidence/19/host-0.1.26.md)。若本机三处一致而聊天缺项，重新打开聊天或重启 Codex 再验。仍有差异时核对插件启用状态和宿主可见范围。

维护新版时，同步 `plugin.json`、`.codex-plugin/plugin.json` 和 MCP `initialize` 返回的版本。聊天工具在 `skills/open-canvas/SKILL.md` 中保留调用指引，面板专用工具由 `batch-workbench-panel.html` 引用。运行 `node --test test/editor/plugin-upgrade.test.js` 核对注册与升级逻辑。

## 在当前聊天打开工程画布

在 Codex 聊天中通过 `@` 选择叠境，发送「打开画布」。叠境在当前聊天右侧打开图版画布，与独立网页共用同一工程和界面。首次打开时显示工程列表和「导入界面图片」。也可以发送「打开桃园乱斗21的1-loading界面」一类包含完整工程名与界面名的指令。

`layerscene_open_canvas` 支持用 `projectName` 或 `projectId`、`pageName` 或 `pageId` 精确指定目标。打开顺序是明确指定的位置、当前聊天实际显示的画布位置、当前聊天可核对的最近位置、工程列表。刷新按编辑器当前地址恢复。指定图版可传已核对的 `nodeId`，明确编辑分层可传 `view:"layers"`。打开原任务、组件观察、回接或交付回执时使用工具返回的完整地址。不同聊天可打开同一工程，各自选择界面。「更多」提供工程对话、项目与聊天、ChatGPT 订阅和 Codex 连接设置。

顶部独立显示工程名，点「返回工程列表」后确认。左栏右上角可折叠界面列表，左栏底部可新建、删除和重命名界面。画布底部「当前界面」提供原图版本、调整画布尺寸、编辑工程分层、单页导出和屏幕尺寸预览。交付范围就绪后可从底部进入「工程交付」。从顶部「查看更多」看已采用整图、审核与交付回执。审核、回执、文件和批次预览用右上角关闭按钮返回发起处。「工程任务」查看整个工程的记录，「本界面任务」直接筛选当前界面。「更多 → 导入界面图片」用于建立界面原图，「管理素材与参考」用于管理已入库的素材。

### 在工程界面确认复用审核 PNG

1. 在原界面的「复用确认」查看该页已登记的范围。可点「复制打开指令」发送到同一聊天，或在已打开该界面的聊天中说「@叠境 打开当前界面的复用确认」。
2. 在 Codex 的工具结果中展开「打开工程界面复用确认」，在右侧原生面板核对工程、界面、图版、清单、组件和新增生图 0 次，然后点「确认并继续」。当前聊天按原请求复用审核通过的原 PNG。
3. 点原生面板或工程中的「刷新回执」，查看同一请求编号。若宿主响应待核对或原聊天仍在执行，沿该编号查询。另一聊天或重开后打开同一工程界面的复用确认即可读取原回执。

打开工具 `layerscene_open_project_canvas_reuse` 接受已核对的 `canvasUrl`。有多条登记时同时提供原 `batchId`。本机服务管理者可向 `POST /api/batch-workbench/{batchId}/project-canvas-reuse` 提交 `projectId`、`pageId`、`sourceVersionId`、`listEntryId` 和 `componentIds`，每个批次登记一条范围。工程图版和当前清单依据图必须是同一字节版本，所选审核 PNG 沿原制作凭据核对。确认、原请求和完成回执随原批次保存。

## 在聊天生成正式双包

在原工程旁向叠境指出要交付的整批或具体界面，并提供本机交付目录。例如「@叠境 把 Loading、官职可领取和官职已领取生成正式美术包与程序包，保存到我指定的目录。」叠境核对实际页面、已保存的还原稿、适配确认和字体观察。有待处理项时，可沿返回的地址回原页面完成核对。部分交付按明确指定的全部页面执行。

交付完成后，从聊天中的原页链接打开共享回执，查看共同确认版次并打开两个包。重复提交、刷新或在另一聊天继续时，沿原交付编号读取同一回执。

## 在当前聊天打开批次工作台

在 Codex 聊天中通过 `@` 选择叠境，发送「打开批次工作台」。右侧工作台接受一张或多张本机图片的绝对路径，以及素材目录。用户也可在聊天提供路径或确认原件保存目录后使用宿主可读的聊天附件。批次记录默认随素材存放，工作目录可另选。工作台显示各处理项的登记 SHA-256、实际来源和业务状态。目录新增图片由用户选入，已有文件的变化或缺失显示在对应登记项。

`layerscene_batch_workbench` 返回当前工作台的完整地址。用原 `batchId`、链接或「已保存批次」在其他聊天或重开 Codex 后继续。工作台顶部的工程入口可返回分层编辑器。

插件优先复用 [4325 上的叠境服务](http://127.0.0.1:4325/)。服务未运行时，完整市场包从插件内的 `app/src/editor/start.js` 启动。开发仓库的 `npm start` 会将启动入口和显式配置的工程目录登记到本机私有目录的 `editor-launch.json`。使用仓库来源的缓存插件时，若启动记录失效，请先保存工程，再从当前仓库启动一次编辑器更新记录。

## 向分层工程导入图片

1. 在空画布的同一聊天发送「@叠境 用这张图开始叠境工程」，并提供 PNG、JPG/JPEG 或 WebP 原文件的本机绝对路径。右侧打开一页与源图同尺寸的可编辑界面。
2. 打开已有工程后发送「把这张图导入叠境」。改名或搬动后的同一文件会打开已有界面，同名异图会保留独立界面。需要核对目标时，可以从右侧复制当前完整画布地址给聊天。
3. 聊天附件原件可读时，在聊天确认或更换保存的素材目录。保存好的文件使用原始字节，目录中的同名异内容文件会保留。宿主只显示可视图片时，请先把附件原件保存到本地并提供路径。右侧左栏的「素材目录与原始来源」显示已保存的工程目录和当前界面原始位置。
4. 只要 PNG 或组件清单时可发送「在右侧预览这个文件」，并提供本机文件路径。点「返回画布」继续原工程。清单预览支持 UTF-8 的 TXT、Markdown、CSV 和 JSON。

`layerscene_canvas_context` 读取指定画布地址的工程与界面。 `layerscene_single_image` 的 `import`、`save-attachment` 和 `preview` 分别用于单图导入、附件落盘和临时预览。

使用 `layerscene_batch_images` 从多张聊天附件或一个本机素材文件夹导入。先用 `prepare` 核对实际成员并打开返回的画布地址，文件夹默认从当前层取图。在总览勾选本次范围，再确认导入。结果分别显示「新建」「复用」「需处理」；刷新后仍可打开对应界面或重试原项。已保存的批次可从工程的「聊天导入批次」重新打开。

## 单图换风格

在同一 Codex 聊天中使用叠境随附的 `change-ui-style`。例如，在原界面旁发送「@叠境 把当前页改成积木风格，候选留在这页」，或提供明确原图并发送「@叠境 只输出换风格后的 PNG」。两种交付均沿原 skill 的提示词、候选、审查和正式文件目录。

1. 用 `layerscene_single_restyle` 的 `workflow` 核对规则、参考资料和脚本。文字方向只试做一页一次。已有参考图时按随附规则准备 schema-5 清单。用 `start` 登记原图、风格依据与提示词，核对输出目标和剩余额度。指定界面的请求带上已核对的画布地址和 `delivery:"page"`。普通换风格默认交付文件。
2. 确认前可 `cancel`。确认后用 `begin` 登记调用，仅在 `dispatch.maySubmit` 为真时提交一次。文字试做用 `return` 回接样图。参考图沿原清单保存返回、审查、同步同名组件记录并晋级。使用 `sync` 和原 `requestId` 查看正式 PNG、候选及失败原因。文件交付返回可临时预览的右侧地址，点「返回画布」回到原工程界面。
3. 在原界面的「界面换风格候选」刷新结果，查看原有和新视觉稿。正式 PNG 可点「采用为视觉依据」，供后续组件分析。回接关联最初的工程、界面、源图版本和原调用的提示词。历史提示词按可信原登记摘要核对正文，摘要待核对时在原任务中提示。有关图版预览、定位和审核入口，见[工程画布使用说明](../../docs/editor.md#工程画布中的审核返修和交付)。

## 整批换风格

在同一聊天按 `change-ui-style` 建立一份原图片制作清单。使用 `layerscene_batch_restyle` 的 `start` 核对实际取图范围并登记批次。同字节来源按照 `workItems` 中的一项沿原 skill 制作。默认交付正式 PNG，也可按已核对的原图导入批次或逐图目标关联工程界面。

打开返回的总览地址，逐来源查看原候选、正式文件位置、依赖和失败原因。通过「核对原批次」或带原 `batchId` 的 `sync` 刷新。可从总览进入原界面采用正式稿，再回到批次核对已采用的版本。

## 组件识别、装配与交付

在左侧用自然语言按叠境随附规则识别组件，例如发送「识别当前界面的组件」或「为这批图识别组件」。右侧查看选定图版、组件观察框和对应清单。制作范围和审核沿原 skill 确认，右侧卡片可追踪候选、合格 PNG 与失败原因。已有成果可从聊天指定本机目录，在右侧核对原图、清单和交付文件。

在「批量组件总览」展开各图的系列核对结果，查看新增、状态变化、共用项的位置和待核对问题。「查看来源」定位到原图版的具体组件，「返回组件批次」回到总览。只有共用项的后续页保留零件清单。

从合格卡片拖放单件，或在组件批次预览并采用勾选的就绪布局。标题、按钮文案和数值可作为独立文字层编辑。单页从顶部「导出」交付。批量可在「聊天导入批次」或「组件批次」勾选并导出，每页有独立目录，包含原 PNG、整屏预览和布局。

## 工程主聊天工具

STDIO MCP 服务继续提供单文字候选和已有素材交付的工具及 MCP Apps 资源。

## 工程范围

单文字范围包含 `origin`、`projectId`、`pageId`、`instanceId`、`targetThreadId`、`role` 和 `allowSubmit`。职责值为 `interface-design` 或 `component-production`。文字候选提交仅在组件制作职责且 `allowSubmit: true` 时可用。范围由本机服务管理者在启动前明确核对。

历史独立验收范围在 `.scratch/usability-and-integration/evidence/02-design-scope.json` 与 `02-component-scope.json`。在 `E:\LayerScene` 中可通过显式范围文件调用公开工具：

```powershell
node plugins/layerscene/server.mjs --scope .scratch/usability-and-integration/evidence/02-design-scope.json --call '{"name":"layerscene_read_target"}'
```

不提供 `--call` 时使用逐行 JSON-RPC 的 MCP STDIO 协议。两个插件入口 `.mcp.json` 与 `mcp.json` 均用 `--canvas-config` 加载同目录的 `canvas.json`，供聊天打开完整画布并操作本机工程。单工程历史任务单独以 `--scope` 或 `LAYERSCENE_PLUGIN_SCOPE` 指定已批准的实际范围文件。`scope.json` 保留了一个历史工程的只读界面设计范围，当前读取返回工程已删除。

## 工具

| 工具 | 参数及结果 |
| --- | --- |
| `layerscene_read_target` | 无参数，读取限定目标和版本，返回工程、职责、聊天范围及实际文字。 |
| `layerscene_submit_text_edit` | `requestId`、`text`，通过既有 `/api/codex/requests` 提交普通文字候选；原请求标识重试只查询原结果。 |
| `layerscene_request_state` | `requestId`，查询该工程、页面、文字层及目标聊天的原执行回执，并附同一候选的当前状态。 |

界面资源为 `ui://layerscene/canvas-v1.html`，使用 `ui/initialize`、`tools/call` 与宿主交互。`layerscene_read_target` 工具元数据同时声明 `openai/ui.entrypoints: [{type:"thread"},{type:"global"}]`，供支持的宿主显示聊天面板与侧栏全屏入口。

最小画布按服务返回的真实页面尺寸、文字层位置及基本文字样式呈现当前目标，收到工具结果即可刷新。资源中的画布预览只读，完整页面的所有图层与编辑工具由完整编辑器提供。单文字候选提交按下述契约工作。后续整合可复用此 UI URI 注册方式、`tools/call` 工程服务边界及本地完整编辑器地址。服务的跨站访问保护继续适用。

刷新按钮有重复点击保护与连接超时反馈。插件未加载时，本机完整编辑器继续可用。资源声明和受控协议测试通过不证明当前桌面实际显示面板，仍需安装后的宿主验收。

服务复用既有工程 HTTP 接口与现有候选采用流程，不自动采用结果、授予图片预算或创建聊天。凭据仅在本机进程与原服务之间传递；重定向被拒绝，来源限定为 `127.0.0.1`。网络错误不触发重新派发，恢复后使用原 `requestId` 查询。

## 单文字最小契约

工具读取结果中的 `projectId`、`pageId`、`instanceId`、`targetThreadId`、`role` 和 `revision` 确定当前目标及内部职责。生产入口独立核验已有绑定。

1. 读取同一范围内的普通文字，核对当前内容与版本。只有 `textSubmissionAllowed:true` 时面板开放输入；该值由启动范围的 `allowSubmit:true` 和 `role:component-production` 共同决定，工具端仍逐次校验，面板不接收范围覆盖。
2. 用户填写 1 至 4000 字的明确要求并点击“提交文字候选”。面板生成一个稳定 `requestId`，同一面板中的该次要求与标识保持，提交开始后锁定输入及重复提交。
3. “查询原请求”只调用 `layerscene_request_state`。排队、忙碌、连接错误或等待超时后保留原标识及要求；查询不创建新请求，也不自动重发。其他原请求或文字目标的返回保留为待核对。
4. 完成时分别显示原执行状态和当前候选状态。`status`、`response`、`source`、`application` 是冻结执行回执；`application.status:candidate` 表示执行当时生成了候选。查询在核对原范围后读取同一工程快照，按工程、页面、文字层、原请求及候选标识精确关联；附加的 `currentCandidate` 只含候选标识、当前状态、采用时间及工程版本。候选状态表达持久采用记录，`candidate` 表示尚未记录采用，可否采用仍需在完整编辑器核对。已采用显示采用事实；读取失败、候选缺失或不匹配显示当前采用状态待核对，原执行终态保持。附加工程读取的共用期限从查询开始计时；原回执已取得时，8 秒期限届满即降级回包，为面板 10 秒宿主等待保留余量。后续查询失败或超时时，面板保留此前已核对的执行终态，仅将当前采用状态标为待核对；从未核对到终态时准确显示结果待核对。工程当前的 `adopted` 状态优先，不用目标变化推翻采用记录。
5. 点击“打开完整编辑器”后，面板可请求支持链接能力的宿主打开 `http://127.0.0.1:4325/`。宿主无法确认时，按面板提示复制同一地址到本机浏览器。在共用工程查看、明确采用、保存或继续本地编辑。状态查询只读，点击“刷新画布”读取当前文字。当前面板只管理一次要求，重开前请保留所显示的原 `requestId`，重开后可用查询工具核对原请求。

公开协议及隔离工程回归验证该软件契约。面板脚本测试使用受控宿主桥。真实侧栏面板已核对目标和职责，原单文字请求已有真实回流、采用、保存和冷重开证据。更新后的真实侧栏已取得导航宿主回执，固定地址可手工返回。实际侧栏单次零图片提交、原请求查询、候选回流及完整编辑器原位置预览已通过，见[新侧栏现场](../../.scratch/open-tasks-20261110/u02-editor-return-review.md)。完整插件采用及同任务收益由工作流07核对。见 [U02验收记录](../../.scratch/usability-and-integration/evidence/20261110-U02-acceptance.md)和[侧栏面板记录](../../.scratch/open-tasks-20261110/u02-real-side-panel.md)。

## 已有素材交付

W06 专用面板 `ui://layerscene/existing-assets-v1.html` 由 `mode: "existing-assets"` 明确启用。面板按配对摘要核对文字与整屏渲染代码，版本待核对时可查询原请求和已有交付。通用零生图复用按所选清单成员确认，W06 另需冻结同一主聊天的双职责、七层布局及完整工程备份。

专用模式以 W06 的两件合格 PNG、三条独立普通文字、原底图和蒙层以及七层布局为输入。准备时使用独立验收工程内的等同起点页，先经正式入口逐页分析、审阅清单，再记录本页实际清单、参考、图层和绑定。两路各自保存原请求、装配和审核记录。

| 范围字段 | 冻结值 |
| --- | --- |
| `origin`、`projectId`、`pageId`、`targetThreadId` | 本机服务、已批准的工程、独立验收页和原工程主聊天。 |
| `allowSubmit`、`allowProjectBackup` | 明确批准业务提交和附上整个独立验收工程的可编辑备份时分别设为 `true`。 |
| `workflow.operationId`、`workflow.bindings` | 稳定的本次操作标识，及同一主聊天的当前 `planning`、`editing` 绑定 ID。 |
| `workflow.listDigest`、`workflow.reference` | 当前页的已审阅组件清单摘要，以及冻结结构参考的 `id`、`sha256`。 |
| `workflow.members` | 两条 `{componentId, sourceComponentId, versionId, sha256, assessment}`。`componentId` 对应本页清单编号，`sourceComponentId` 属于合格原版本，`assessment` 记录对照适用依据。 |
| `workflow.designInstructions` | 冻结的文字设计建议要求。服务固定图片上限 0。 |
| `workflow.productionReview` | `coverage: "full"`、底图和蒙层的 `preservedLayerIds`、六项 `preservation`（`layout`、`text`、`values`、`overlay`、`artwork`、`changeArea`），以及三条 `textDependencies`（`textIndex`、`content`、`kind`、依赖底板时的 `componentId`）。 |
| `workflow.layout` | `width: 640`、`height: 480`，`retained: [{instanceId, versionId, sha256, placement, z}]`、`images: [{componentId, placement, z}]` 和 `texts: [{textIndex, role, placement, z, style}]`。`placement` 使用 `x`、`y`、`width`、`height`、`rotation`，`z` 为正式七层从底至顶的顺序，`style` 使用原交付的完整文字样式。三条文字的 `role` 沿用原层的 `ordinary`、`value`、`ordinary`，对应清单的 `fixed`、`variable`、`fixed`。 |

1. 打开已有素材面板，点击“刷新并查询原请求”。服务冷启动后，可点击“打开已保存工程”。核对同一主聊天的两种职责、本页、两件原版及三条文字。界面显示本次新增图片调用 0 次。
2. 点击“确认提交设计建议”。服务核对当前选中的原清单、参考、两层起点和双职责，再以固定操作登记提交意图，将零图片文字建议送往规划职责。等待或断开后点击“刷新并查询原请求”，以原请求回执为准。收到已保存的建议后才开始下一步。
3. 点击“确认开始装配与整屏审核”。正式装配服务核验两件合格原版本，组件制作职责沿同一主聊天执行页级收尾。原回调按冻结布局放置两件 PNG、创建三条独立文字，再处理装配后的实际整屏审核。回写与原范围、位置、层级或文字语义冲突时保留当前画布和原请求。批次启用后若尚未登记首个收尾请求，可继续同一批次。已登记请求通过原标识查询。
4. 确认面板显示整屏审核完成及七层原布局已核对。点击“保存并复核磁盘版本”，核对已保存版本并保留当前编辑历史。服务冷启动后，可另行打开已保存工程复核。点击“查看正式整屏预览”，对照真实布局、可读性与独立图层后，再点击“确认导出原 PNG、布局和完整备份”。
5. 在本机交付目录或“正式交付文件”查看四份原 PNG、整屏预览、布局、组件清单、文件清单及完整备份。首次打开文件由同源编辑器建立本机浏览器会话。连接中断或重开面板后，沿原交付标识查询本机目录与文件。原快照已失效且无交付时，可重新核对预览。恢复测试使用正式编辑器的工程备份导入，在独立恢复工程修改数值、保存重开并核对原工程保全。

本模式复用现有设计、装配、保存及导出 HTTP 接口。面板分段读取冻结的四份 PNG，并使用版本配对已核对的编辑器文字和整屏渲染源码。源码摘要待核对时，面板保留原任务入口并提示加载匹配版本。完整备份由正式工程服务写入本机交付目录。交付清单关联冻结操作、装配批次、页面和范围摘要，插件查询返回本机定位及文件列表。准备、装配、保存和交付在真实宿主的实际结果及两入口比较指标见 [W07 比较口径](../../.scratch/workflow-reliability/evidence/07-same-task-comparison.md)。

## 身份与宿主加载

范围文件只是授权范围，工具返回的 `hostIdentity: unverified` 明确表示尚未从插件宿主取得当前调用聊天证明。现有业务入口仍执行生产核验。本机身份适配见 `src/editor/local-codex-identity.js`：仅查询原操作或绑定明确指定的线程，读取本机原生项目关系与接收事件，不向调用者返回聊天正文。此私有索引适配依赖当前 schema，漂移时返回未知；它不是官方公开身份 API。

### 首次安装

官方[插件打包说明](https://developers.openai.com/plugins/build/plugins)和[本机 STDIO 说明](https://developers.openai.com/plugins/deploy/desktop-only)介绍本地插件接入。仓库的 `plugins/.agents/plugins/marketplace.json` 声明 `layerscene-local`。开发者首次使用仓库来源时，在仓库根目录运行以下命令。

```powershell
codex plugin marketplace add ./plugins --json
codex plugin add layerscene@layerscene-local --json
```

已有安装按[升级与注册验收](#升级与注册验收)操作。2026-11-06 的[早期宿主加载记录](../../.scratch/usability-and-integration/evidence/02-plugin-live-discovery.json)对应当时的工程范围工具和面板。
