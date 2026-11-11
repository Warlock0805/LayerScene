# 叠境本机接入候选

本目录提供无依赖的 STDIO MCP 服务、MCP Apps 资源和同一工具入口的命令行方式，访问已经运行的叠境编辑器。产品服务仍使用 `http://127.0.0.1:4325/`。

## 工程范围

启动前由本机服务管理者准备范围文件，包含 `origin`、`projectId`、`pageId`、`instanceId`、`targetThreadId`、`role` 和 `allowSubmit`。职责值为 `interface-design` 或 `component-production`。文字候选提交仅在组件制作职责且 `allowSubmit: true` 时可用；所有工具都不能覆盖启动范围。

历史独立验收范围在 `.scratch/usability-and-integration/evidence/02-design-scope.json` 与 `02-component-scope.json`。在 `E:\LayerScene` 中可通过显式范围文件调用公开工具：

```powershell
node plugins/layerscene/server.mjs --scope .scratch/usability-and-integration/evidence/02-design-scope.json --call '{"name":"layerscene_read_target"}'
```

不提供 `--call` 时使用逐行 JSON-RPC 的 MCP STDIO 协议。插件 `mcp.json` 启动 `${PLUGIN_ROOT}/server.mjs`，读取同目录的 `scope.json`。该文件保留历史工程的只读界面设计范围，当前读取返回工程已删除；后续实际操作须由管理者重新核对并冻结本次获授权的精确范围。缺少范围会明确停止，服务不自动选择工程。也可直接以 `--scope` 或 `LAYERSCENE_PLUGIN_SCOPE` 指定实际文件。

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

仓库候选版本为 `0.1.2`。工具读取结果中的 `projectId`、`pageId`、`instanceId`、`targetThreadId`、`role` 和 `revision` 确定当前目标及内部职责；这些范围字段不证明当前调用聊天身份。生产入口继续独立核验已有绑定。

1. 读取同一范围内的普通文字，核对当前内容与版本。只有 `textSubmissionAllowed:true` 时面板开放输入；该值由启动范围的 `allowSubmit:true` 和 `role:component-production` 共同决定，工具端仍逐次校验，面板不接收范围覆盖。
2. 用户填写 1 至 4000 字的明确要求并点击“提交文字候选”。面板生成一个稳定 `requestId`，同一面板中的该次要求与标识保持，提交开始后锁定输入及重复提交。
3. “查询原请求”只调用 `layerscene_request_state`。排队、忙碌、连接错误或等待超时后保留原标识及要求；查询不创建新请求，也不自动重发。其他原请求或文字目标的返回保留为待核对。
4. 完成时分别显示原执行状态和当前候选状态。`status`、`response`、`source`、`application` 是冻结执行回执；`application.status:candidate` 表示执行当时生成了候选。查询在核对原范围后读取同一工程快照，按工程、页面、文字层、原请求及候选标识精确关联；附加的 `currentCandidate` 只含候选标识、当前状态、采用时间及工程版本。候选状态表达持久采用记录，`candidate` 表示尚未记录采用，可否采用仍需在完整编辑器核对。已采用显示采用事实；读取失败、候选缺失或不匹配显示当前采用状态待核对，原执行终态保持。附加工程读取的共用期限从查询开始计时；原回执已取得时，8 秒期限届满即降级回包，为面板 10 秒宿主等待保留余量。后续查询失败或超时时，面板保留此前已核对的执行终态，仅将当前采用状态标为待核对；从未核对到终态时准确显示结果待核对。工程当前的 `adopted` 状态优先，不用目标变化推翻采用记录。
5. 点击“打开完整编辑器”后，面板可请求支持链接能力的宿主打开 `http://127.0.0.1:4325/`。宿主无法确认时，按面板提示复制同一地址到本机浏览器。在共用工程查看、明确采用、保存或继续本地编辑。状态查询只读，点击“刷新画布”读取当前文字。当前面板只管理一次要求，重开前请保留所显示的原 `requestId`，重开后可用查询工具核对原请求。

公开协议及隔离工程回归验证该软件契约。面板脚本测试使用受控宿主桥。真实侧栏面板已核对目标和职责，原单文字请求已有真实回流、采用、保存和冷重开证据。更新后的真实侧栏已取得导航宿主回执，固定地址可手工返回。实际侧栏单次零图片提交、原请求查询、候选回流及完整编辑器原位置预览已通过，见[新侧栏现场](../../.scratch/open-tasks-20261110/u02-editor-return-review.md)。完整插件采用及同任务收益由工作流07核对。见 [U02验收记录](../../.scratch/usability-and-integration/evidence/20261110-U02-acceptance.md)和[侧栏面板记录](../../.scratch/open-tasks-20261110/u02-real-side-panel.md)。

## 身份与宿主加载

范围文件只是授权范围，工具返回的 `hostIdentity: unverified` 明确表示尚未从插件宿主取得当前调用聊天证明。现有业务入口仍执行生产核验。本机身份适配见 `src/editor/local-codex-identity.js`：仅查询原操作或绑定明确指定的线程，读取本机原生项目关系与接收事件，不向调用者返回聊天正文。此私有索引适配依赖当前 schema，漂移时返回未知；它不是官方公开身份 API。

官方[插件打包说明](https://developers.openai.com/plugins/build/plugins)和[本机 STDIO 说明](https://developers.openai.com/plugins/deploy/desktop-only)提供本地安装方式。`plugins/.agents/plugins/marketplace.json` 提供 `layerscene-local` 本地来源；本机 CLI 从来源根下这一标准位置发现清单。当前安装版 `codex plugin marketplace add --help` 与 `codex plugin add --help` 已确认支持下列命令：

```powershell
codex plugin marketplace add E:\LayerScene\plugins --json
codex plugin add layerscene@layerscene-local --json
```

2026-11-06，主代理已按上述方式成功注册并安装 `layerscene@layerscene-local`，版本 `0.1.1`，安装缓存位于 `C:\Users\Administrator\.codex\plugins\cache\layerscene-local\layerscene\0.1.1`。正式 CLI 确认已启用，已安装包可通过同一公开工具读取批准工程。

当前开发会话的实际工具目录已列出 `layerscene_read_target`、`layerscene_request_state` 与 `layerscene_submit_text_edit`，并实际调用只读工具成功读取批准工程 revision 10 的同一文字目标。安装后曾观察到组件测试聊天一个新回合的工具目录为空；后续开发会话发现工具表明存在延迟加载，不能由此推定两条测试聊天均已加载。

已安装包的 STDIO 资源清单与 `resources/read` 实际返回 `ui://layerscene/canvas-v1.html`，MIME 为 `text/html;profile=mcp-app`；读取工具声明聊天与全屏入口。上述事实证明工具可用及资源可读取，Codex 对该 UI 资源的实际获取、面板显示与完整工作区采用仍待验证。当前 CLI 没有插件重载命令。完整画布当前可通过 Codex 已有浏览器面板打开统一 `4325` 地址；该入口与 MCP Apps 插件面板分别记录。实际加载证据见 `.scratch/usability-and-integration/evidence/02-plugin-live-discovery.json`。
