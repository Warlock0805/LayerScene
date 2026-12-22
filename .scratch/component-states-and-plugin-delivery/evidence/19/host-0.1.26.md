# 叠境 0.1.26 本机、画布与聊天验收

2026-12-21 · 版本提交 `b2667ae6` · [首次安装](../../issues/16-windows-plugin.md) · [切换与恢复](../../issues/19-plugin-upgrade-recovery.md)

## 安装和运行状态

| 检查对象 | 实测结果 |
| --- | --- |
| 本机插件 | `npm run plugin:upgrade` 从 `0.1.25` 升至 `0.1.26`，备份位于 `.runtime/codex-plugin-backups/upgrade-5jz8t9/0.1.25`。`npm run plugin:check` 核对仓库、发布源和安装一致。 |
| 画布服务 | 原进程在 `http://127.0.0.1:4325/` 返回 HTTP 200 和叠境响应头。检查时有两个连接，其他窗口的工程保存和任务状态待确认，未重启。新版服务尚待核对。 |
| 主聊天 | 2026-12-21 首次检查时仅名称匹配。2026-12-22 从同一主聊天的 `ALL_TOOLS` 提取 20 个工具名，传入 `npm run plugin:verify`，退出码 0。真实 `action=probe` 样本返回单图 A 和系列 B 的灰度均为 0.4，点击行为分别为不可点和可点，文字 T 灰度 1、交互待核对。颜色、保护区及两处制作目标摘要声明经 `verifyChatEvidence` 核对通过。 |
| 新加载插件的子代理聊天 | 工具名称与公开清单匹配，实际离线调用 2 组有效样本、4 组错误输入。下列声明与调用记录来自此会话。 |
| 面板 | 核对了 7 个专用工具的静态注册和引用，真实面板操作待验。 |

## 新会话的工具名称

从新会话的 `ALL_TOOLS` 筛出全部前缀为 `mcp__layerscene__` 的名称，以下 JSON 数组经标准输入送入 `npm run plugin:verify`。退出码 0。

```json
[
  "mcp__layerscene__layerscene_adopt_screen",
  "mcp__layerscene__layerscene_batch_component_assets",
  "mcp__layerscene__layerscene_batch_component_production",
  "mcp__layerscene__layerscene_batch_images",
  "mcp__layerscene__layerscene_batch_restyle",
  "mcp__layerscene__layerscene_batch_resume",
  "mcp__layerscene__layerscene_batch_style",
  "mcp__layerscene__layerscene_batch_visuals",
  "mcp__layerscene__layerscene_batch_workbench",
  "mcp__layerscene__layerscene_canvas_context",
  "mcp__layerscene__layerscene_component_observation",
  "mcp__layerscene__layerscene_component_production",
  "mcp__layerscene__layerscene_image_version_edit",
  "mcp__layerscene__layerscene_open_canvas",
  "mcp__layerscene__layerscene_open_project_canvas_reuse",
  "mcp__layerscene__layerscene_open_skill_results",
  "mcp__layerscene__layerscene_project_delivery",
  "mcp__layerscene__layerscene_return_batch_execution",
  "mcp__layerscene__layerscene_single_image",
  "mcp__layerscene__layerscene_single_restyle"
]
```

```text
> plugin:verify
> node scripts/check-plugin.mjs --chat-stdin

仓库 0.1.26，共 27 个工具，聊天 20 个，面板专用 7 个。
发布源一致 E:\LayerScene\.runtime\codex-plugin-release\0.1.26\plugins\layerscene
安装版本及工具一致 C:\Users\Administrator\.codex\plugins\cache\layerscene-local\layerscene\0.1.26
当前聊天工具与公开清单一致。
```

`layerscene_component_production.target` 及 `layerscene_batch_component_production.items[].target` 的实际声明均含 `productionListSha256?: string` 和 `productionPlanDigest?: string`。批次的 `items` 可选，数组内的 `target` 必填。未调用制作工具。

`layerscene_component_observation` 的 `action` 明列 `probe`。单图和系列的 `instanceDetails`、单图的 `palette`、普通文字的 `presentation` 和 `interactable` 均显示为可选 `unknown`。普通文字还公开 `placementId`、`controlId`、`condition`、`actionHint` 和 `restoreWhen` 可选字符串。

## 离线参数实测

仅调用上述观察工具的 `action=probe`，未传文件、画布或顶层目标。两组有效样本均按预期字段与实际 `structuredContent` 递归比对，数组次序与所有字段、值一致。表中各实例依次列出 `placementId`、`presentation.grayscale` 和 `interactable`。

| 合成样本 | 单图 | 系列 | 普通文字 | 目标色及保护区数 |
| --- | --- | --- | --- | --- |
| [聊天离线核对状态和配色样本](../../../../test/editor/codex-plugin.test.js) | A 0.4 false | B 0.4 true | T 1 null | `#4b81bf`，1 |
| 双实例 | S0 0 true、S1 1 null | R0 0 null、R1 0.875 false | W0 0 true、W1 0.625 false | `#Fabc08`，2 |

双实例的三类状态均保留 `controlId`、`condition`、`actionHint` 和 `restoreWhen`，单图及系列还保留 `owner`、`ownerInstance`、`z`、`occlusion`、`completeness` 与 `progress`。单图配色的 `group`、`difference`、`target`、`evidence`、`protect`、`structureChanged` 与 `materialChanged` 均一致。

另有四次错误输入均返回 `isError: true`。单图灰度 `invalid`、系列灰度 `-0.1` 和文字灰度 `1.1` 均提示“请核对 presentation.grayscale，重开聊天后重试。”单图目标色 `blue` 提示“请核对 palette.target 的 #RRGGBB 色值，重开聊天后重试。”

## 面板专用入口

将上面的实测名称、宿主两处制作工具原始声明和首组实测回包传入 `src/editor/plugin-chat-check.js` 的 `verifyChatEvidence`，得到“聊天已生效 · 工具名称匹配 · 嵌套字段通过 · 本机面板专用入口已核对”。安装版 `batch-workbench-panel.html` 与仓库文件内容一致，引用以下 7 项专用工具，都未出现在聊天工具名中。

- `layerscene_claim_batch_execution`
- `layerscene_confirm_project_canvas_reuse`
- `layerscene_note_batch_execution`
- `layerscene_note_project_canvas_reuse`
- `layerscene_prepare_native_batch_reuse`
- `layerscene_read_native_batch_reuse`
- `layerscene_read_project_canvas_reuse`

新会话复验仅调用离线观察工具，未从聊天打开画布、重启服务、触发面板操作或派发制作。独立 Windows x64 首装、真实市场切换与回退仍待实测。
