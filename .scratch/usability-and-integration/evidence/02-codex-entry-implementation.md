# Codex 接入候选与能力证据

日期：2026-11-06。基线：`b6fce6906da4d62613255bd8e8d2aae290d6ee6d`。

## 可运行入口

`plugins/layerscene/server.mjs` 是可直接运行的单工程 STDIO MCP 服务，也支持 `--call` 调用同一公开工具。服务通过既有编辑器 HTTP 接口读取普通文字目标、提交文字候选请求及查询原结果。候选继续由编辑器的公共采用入口处理，保存和重开仍使用同一工程服务。

已实现工程/页面/实例/目标聊天范围校验、只读职责、明确提交许可、稳定请求标识、原请求查询、跨目标拒绝与凭据隔离。连接错误和未知结果不会自动重发。宿主面板资源使用 MCP Apps 桥并提供读取按钮与连接反馈。

## 自动化证据

测试通过公开 MCP STDIO、真实本机 HTTP 与真实工程服务，不调用内部私有编辑函数。只有外部 Codex 队列使用受控替身。

| 场景 | 已观察结果 |
| --- | --- |
| 初始化与读取 | 返回原工程和“原始文字”，宿主身份仍为 `unverified`；MCP 可读取实际 HTML 资源。 |
| 提交、重复操作 | 相同请求只保留一次派发；同标识更换要求被拒绝。 |
| 未知与迟到 | 超时显示 `unknown`，查询不重发；认证迟到回复成为原目标候选。 |
| 本地采用 | 采用候选后文字为“接入成功”，原样式保留，保存并重开仍一致。 |
| 生产核验缺失 | 未建立真实绑定时明确拒绝派发，本地读取和手动文字编辑继续有效。 |
| 本机身份来源 | 仅允许登记线程；核对原生项目映射及原生接收事件；错误摘要、其他线程、过期、消息文件篡改及目录外路径拒绝。 |

TDD 记录：首个 MCP 行为在服务缺失时失败，实现后通过；候选提交在工具缺失时失败，实现后通过；桌面新线程的原生 `project_id` 为 NULL 的真实状态导致身份未知，补充精确桌面归属规则前对应测试失败，适配后通过；管理消息文件的摘要接收证明在未支持时失败，完成后通过。

受限账户最初在本机回环连接返回 `EACCES`；临时目录改为当前工作区内独立目录，HTTP 自动化经平台批准的普通 Node 进程运行。测试未启动 Codex 环境或固定产品服务。

回归命令：`node --test test/editor/codex-plugin.test.js test/editor/local-codex-identity.test.js test/editor/codex-editing.test.js test/editor/manual-binding.test.js`，共 32 项通过。临时工程和测试数据库均位于独立临时目录；本机真实 Codex 数据只读查询。

## 本机真实证据

主代理已实际注册 `layerscene-local` 来源并安装、启用 `layerscene@layerscene-local`，版本 `0.1.1`，缓存位于 `C:\Users\Administrator\.codex\plugins\cache\layerscene-local\layerscene\0.1.1`。已安装包通过显式范围实际读取了统一 `4325` 工程的页面尺寸与文字。正式 CLI 只读发现确认安装和启用状态，见[安装及加载证据](02-plugin-installation.json)。

现有组件测试聊天在安装后的回合 `01a1af8a-4321-7ec2-992a-dcae1e95a647` 中仍未发现 LayerScene 工具。原生 `custom_tool_call` / `custom_tool_call_output` 配对 `call_a2029f13478b4ed08e2d3ac14c558c79` 的目录过滤结果确为 `[]`。未重启整个桌面，插件面板实际加载为**尚未验证**。当前正式 CLI 没有插件热重载子命令；新聊天可否直接加载仍需实测。

主代理通过真实桌面工具创建两条测试聊天，以下身份由本机权威索引按精确 UUID 只读核对：

| 职责 | 真实聊天 UUID | 核对结果 |
| --- | --- | --- |
| 界面设计 | `01a1af6f-c5f7-73b2-938b-63f8967e3b8b` | `local`，未归档，项目与根目录一致。 |
| 组件制作 | `01a1af6f-e074-7171-9fa1-ba211c361047` | `local`，未归档，项目与根目录一致。 |

工具项目 ID 为 `ab321b9f-c672-447a-87b3-13efdb30a346`；本机映射后的原生项目 ID 为 `01a18b7a-6d2b-7f81-95ad-c2229eab99cc`，名称“叠境 · LayerScene”，根目录 `E:\LayerScene`。两条新线程的 `threads.project_id` 当前均为空，桌面 `thread-project-assignments` 与 `thread-project-membership-host-ids` 精确记录了上述归属。仅当原生字段为空、桌面项目/宿主及 cwd 都匹配时采用该映射；已有非空冲突不覆盖。

主代理在统一 `4325` 服务创建独立工程 `80b241b8-8aa7-442b-ad55-7d6efc693da4`，页面 `1b9e81e7-0a99-4001-adee-c2859942057a`，普通文字层 `3f270a40-b2cf-47da-88d2-2661841943f3`。实际 CLI 读取获得 revision 3、文字“新工程验收文字”及原样式。两职责范围分别保存在相邻的 `02-design-scope.json`、`02-component-scope.json`。

两条聊天均实际执行该 CLI 并返回同工程 revision 3、相同目标与文字。随后按原生接收事件精确核对 `probe-02-design-20261106`、`probe-02-components-20261106` 和探测摘要，均返回 `verified`，见 [原生接收证据](02-native-receipts.json)。真实 `send_message_to_thread` 与 `create_thread` 入站记录为 `codex_app` 命名空间的 `functionCallOutput`，带 `<codex_delegation>`、实际来源聊天 ID 和输入；核验同时限定来源聊天 `01a1aed1-451d-7391-b5f0-862e1def14dd`。这些范围标识只用于本次探测关联，不替代正式业务摘要。

正式本机 `codex queue` 已向上述界面设计聊天投递一条零图片文字消息，返回队列消息 `01a1af78-9156-7cb0-838e-50ae23bc1d2b`。实际回合 `01a1af78-ade4-7002-9230-5068ce4551b7` 已完成，原生用户消息与回复“队列接入已收到”由官方 `read_thread` 工具核对。执行前后常驻 `codex.exe` PID 清单一致；命令使用同一默认数据目录与既有线程，没有启动交互式 Codex 或另一服务。详情见[队列实测证据](02-queue-receipt.json)。

## 原生身份适配契约

`createLocalCodexIdentity({codexHome,workspaceRoot,expectedRoot,allowedThreadIds,messageDirectory,now})` 返回 `inspectThread`、`verifyIdentity`、`verifyAvailability`、`verifyProbe`。生产省略 `allowedThreadIds` 时仅参数化查询本次明确 proof 或绑定的单个线程 ID；验收传入数组时继续受该精确名单限制。`workspaceRoot`/`expectedRoot` 可选，未指定时从权威 `project_roots` 校验该线程 cwd 的目录归属，指定后还须与真实项目根匹配，不把验收工程根写死为其他工程的配置。

`verifyIdentity` 的 `proof` 只包含查询选择器 `{threadId,projectId}`。可信证据来自本机服务只读获取的权威元数据和原生接收事件。`challenge` 由服务原操作构建，包含 `operationId,digest,createdAt,expiresAt,expectedProject,expectedHost`，时间为毫秒。消息记录必须在有效时间内真实包含原操作及摘要，当前时间也必须在有效期内。

`userMessage` 可证明既有队列实际入站。桌面工具入站须额外提供由服务原操作冻结的 `expectedSenderThreadId`，并核对事件 `type=functionCallOutput`、`namespace=codex_app`、`name=create_thread|send_message_to_thread`、原生委派封套及封套内来源与输入；其他工具输出和 assistant 文本不能通过。`inspectThread` 及 `verifyAvailability` 只核对静态归属和归档，不证明聊天空闲或运行容量。

文件交接时另传服务原队列回执中的 `deliveryMessage: {path,sha256}`。仅允许配置消息目录内的直接普通文件；核对真实路径、文件字节 SHA-256、内部原管理地址/摘要/目标聊天，以及该聊天原生消息实际收到的同一摘要。HTTP 调用方不能指定目录或信任根，proof 中不能传文件路径。验证不会输出消息正文或文件内回写凭据。

管理消息送达原控制聊天，只证明控制聊天接收。新建角色聊天须在其原初始化消息中携带原操作标识及摘要，再核对该新聊天自己的原生接收事件。角色准备层继续负责原操作的单次创建、持久状态、取消、代次、保存及重复回写；重复核验原挑战不授权另一次操作。

`verifyProbe({proof,challenge})` 复用身份接收证明，另接收由服务冻结的 `command`、`code`、`files`。只读取该线程权威 rollout 的末尾 16MiB，要求 `custom_tool_call(name=exec)` 的输入逐字匹配固定代码，真实输出与原 `call_id` 和 `turn_id` 配对，再核对同回合 `commandExecution` 的固定命令、`completed/exitCode=0`、真实标准输出及完整文件范围。PowerShell 启动封套按已实测 JSON 转义结构严格解包；额外文件、不同命令或错误输出关联拒绝。目录探测若由同次固定代码输出，返回原生输出中的 `catalog`，不使用 assistant 转述或回调自报。

凭据保护加载入口由服务保存的 queue receipt 冻结为 `challenge.loaderCode`，同时传入服务保存的 `deliveryMessage:{path,sha256}`。此时原生 `exec` 输入须与 `loaderCode` 逐字一致（仅忽略末尾空白）；适配器重新读取限定消息目录内的常规文件，核对真实 SHA256、`context.kind=host-diagnostic`、目标线程、操作及摘要，并要求信封 `diagnostic.code` 与冻结内层 `challenge.code` 完全相等。缺失信封、改变外层或内层代码均拒绝。未带 `loaderCode` 的直接执行继续匹配 `challenge.code`。该契约不追认旧诊断的非冻结加载代码。

当前执行协议为 `executionProtocol=local-runner-v1`：`challenge.code` 仅包含公开工具目录、固定本机 runner 命令和限定图片读取，`runner:{path,sha256}` 与 `deliveryMessage:{path,sha256}` 均由服务冻结。适配器核对封存信封中的协议、runner、操作、摘要、目标线程、有效期限及完整文件和图片列表，再核对本机 runner 常规文件的真实源码摘要。该协议禁止传入 `loaderCode`，不需要信封内的可执行代码。原生命令及同回合输出仍须精确匹配。runner 进程直接读取认证凭据并回写本机服务，只向工具输出操作、摘要及限定文件结果。

`node:sqlite` 懒加载且仅以只读模式打开；旧 Node 无此可选模块、数据库不可读或 schema 漂移时返回未知，不在产品导入时抛出而阻断本地编辑器。回归已通过受控缺失模块测试。管理信封和 `context.kind=host-diagnostic` 的诊断信封均可使用同一受控消息文件规则；文件路径只能来自服务原队列回执。

真实诊断 `probe-d6d90742c5cc3f8ecdd6a1e8435622d74bd12d88c6682d763b543b194e9910bb` 的原生入站身份、四个限定文件摘要及目录输出均已只读核对。当前宿主命令显示还会采用混合单/双引号的字面量拼接封套，并将已知 Bearer 值替为 `[REDACTED_SECRET]`。适配器仅解码这一确证的 PowerShell `-Command` 封套，不执行或展开 shell 表达式；只对冻结命令中的已知 Bearer 值采用宿主脱敏等价，其他值仍逐字比较。真实命令解包后匹配原冻结命令，见[诊断兼容证据](02-native-probe-compatibility.json)。

该旧诊断的外层代码与原先冻结的内层 `code` 不同，原记录保留待原生核验。新协议使用独立操作及证据，不回写该旧记录。

`local-runner-v1` 的真实诊断 `probe-86520f7c54eae42fcd9598593bae30ebf76dd4ad30927afb2abd7d0a5654783b` 已在设计聊天核验通过，见[固定入口原生证据](02-native-runner-probe.json)。再次只读调用生产 `verifyProbe` 返回 `verified`：原生回合 `01a1afbb-aa3e-7ea3-a59e-0d76df38352c`，固定公开代码精确匹配；原生调用、同回合完成命令和六个限定文件摘要全部关联。实际 `view_image` 输出为 `input_image`，字段为 `type,image_url,detail`，`image_url` 是 PNG 数据 URL；原生图片块为 1，核验结果 `viewedImages` 正确包含该原图。服务能力为 `imageRead/native-image-read` 与 `imageGeneration/native-tool-catalog`；后者只证明工具目录可用，诊断没有调用生图。证据文件保存消息及 runner 摘要、实际文件范围和原生事件标识，不保存执行代码、回写凭据或图片数据。

## 待验收项

最小文字候选请求的真实业务投递与认证回传、面板实际加载及忙碌/断连的真实宿主行为需继续记录。受控状态测试不能替代这些证据。实际生图不属于本次候选测试；图片验收由主代理统一记账。

当前任务保持开放，插件采用取决于真实加载、完整协作链路和操作收益。

## 宿主画布接续

候选 `0.1.1` 的工具元数据声明聊天面板与侧栏全屏入口，资源为 `ui://layerscene/canvas-v1.html`。最小画布使用同一工程服务的真实页面尺寸、当前文字目标、位置及基本文字样式；提供刷新与统一 `4325` 完整编辑器链接。此阶段呈现当前文字目标，所有图层及完整编辑工具由后续画布整合接续；不把只读目标预览当作完整编辑器已经嵌入。

来源根目录为 `plugins/`，实际标准清单为 `plugins/.agents/plugins/marketplace.json`，与当前正式本机 bundled marketplace 的目录层级一致；source.path 相对来源根为 `./layerscene`。当前版本不会把来源根的 `marketplace.json` 识别为入口，首次注册因而返回 `marketplace root does not contain a supported manifest`；采用上述标准层级后正式注册及安装成功。

当前 CLI 具有 marketplace 注册与插件安装命令，但没有单独 validate 命令。只读验证使用仅本次进程有效的两项覆盖：`marketplaces.layerscene-local.source_type="local"` 与 `marketplaces.layerscene-local.source` 指向实际来源根，再执行 `plugin list --marketplace layerscene-local --available --json`，已成功发现候选。需要同时指定来源类型；只覆盖 source 会按受管 snapshot 解析。

当前开发会话的实际工具目录已出现 `mcp__layerscene__layerscene_read_target`、`mcp__layerscene__layerscene_request_state`、`mcp__layerscene__layerscene_submit_text_edit`。实际只读调用返回批准工程 revision 10、原页面和文字目标，内容仍为“新工程验收文字”；`hostIdentity=unverified`，职责和聊天标识仅来自安装范围。此次未调用提交或查询工具。安装后的组件聊天空目录是先前快照；后续开发会话成功发现工具证明延迟加载已发生，两条测试聊天的当前加载情况分别保留未验证。

另以只读 STDIO 协议检查已安装 `0.1.1` 包：`tools/list` 实际返回 UI URI 与 thread/global 元数据，`resources/list` 和 `resources/read` 返回该 HTML 资源，MIME 为 `text/html;profile=mcp-app`，内容 SHA256 为 `318dc6042d928bc74b7c5eabfa80d87eaf3bda3e4979750dc26a067ddb0505f6`。资源包含 MCP 工具桥接与基于工具结果的本机编辑器链接。这证明已安装包能够提供资源，尚不能证明 Codex 已获取并渲染该面板，亦不能证明完整工作区已采用此入口。完整记录见[插件实际发现证据](02-plugin-live-discovery.json)。

Codex 当前已有 `open_in_codex` 的浏览器面板入口，可打开统一 `http://127.0.0.1:4325/` 共用完整画布，不依赖新插件加载。该浏览器承载方式不能证明 MCP Apps 插件面板已经加载，实际界面检查由主代理在统一产品验收中记录。
