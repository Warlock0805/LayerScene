# 叠境本机接入候选

本目录提供无依赖的 STDIO MCP 服务、MCP Apps 资源和同一工具入口的命令行方式，访问已经运行的叠境编辑器。产品服务仍使用 `http://127.0.0.1:4325/`。

## 工程范围

启动前由本机服务管理者准备范围文件，包含 `origin`、`projectId`、`pageId`、`instanceId`、`targetThreadId`、`role` 和 `allowSubmit`。职责值为 `interface-design` 或 `component-production`。文字候选提交仅在组件制作职责且 `allowSubmit: true` 时可用；所有工具都不能覆盖启动范围。

已登记的独立验收范围在 `.scratch/usability-and-integration/evidence/02-design-scope.json` 与 `02-component-scope.json`。在 `E:\LayerScene` 中调用公开工具：

```powershell
node plugins/layerscene/server.mjs --scope .scratch/usability-and-integration/evidence/02-design-scope.json --call '{"name":"layerscene_read_target"}'
```

不提供 `--call` 时使用逐行 JSON-RPC 的 MCP STDIO 协议。插件 `mcp.json` 启动 `${PLUGIN_ROOT}/server.mjs`，读取同目录的 `scope.json`。当前范围为上述已批准验收工程的只读界面设计范围；后续安装前由管理者核对实际批准范围。缺少范围会明确停止，服务不自动选择工程。也可直接以 `--scope` 或 `LAYERSCENE_PLUGIN_SCOPE` 指定实际文件。

## 工具

| 工具 | 参数及结果 |
| --- | --- |
| `layerscene_read_target` | 无参数，读取限定目标和版本，返回工程、职责、聊天范围及实际文字。 |
| `layerscene_submit_text_edit` | `requestId`、`text`，通过既有 `/api/codex/requests` 提交普通文字候选；原请求标识重试只查询原结果。 |
| `layerscene_request_state` | `requestId`，查询该工程、页面、文字层及目标聊天的原请求；返回排队、执行、失败、未知或完成及候选信息。 |

界面资源为 `ui://layerscene/canvas-v1.html`，使用 `ui/initialize`、`tools/call` 与宿主交互。`layerscene_read_target` 工具元数据同时声明 `openai/ui.entrypoints: [{type:"thread"},{type:"global"}]`，供支持的宿主显示聊天面板与侧栏全屏入口。

最小画布按服务返回的真实页面尺寸、文字层位置及基本文字样式呈现当前目标；收到工具结果即可刷新，并提供同一 `4325` 完整编辑器的链接。此资源是当前文字目标的只读画布，完整页面的所有图层与编辑工具由后续画布整合接续。后续整合可继续复用此 UI URI 注册方式、`tools/call` 工程服务边界以及本地完整编辑器地址。当前服务的跨站访问保护保持生效，不通过嵌套跨站 iframe 绕过该边界。

刷新按钮有重复点击保护与连接超时反馈。插件未加载时，本机完整编辑器继续可用。资源声明和受控协议测试通过不证明当前桌面实际显示面板，仍需安装后的宿主验收。

服务复用既有工程 HTTP 接口与现有候选采用流程，不自动采用结果、授予图片预算或创建聊天。凭据仅在本机进程与原服务之间传递；重定向被拒绝，来源限定为 `127.0.0.1`。网络错误不触发重新派发，恢复后使用原 `requestId` 查询。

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
