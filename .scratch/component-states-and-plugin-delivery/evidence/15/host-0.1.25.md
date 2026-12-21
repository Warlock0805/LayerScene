# 叠境 0.1.25 聊天工具与逐实例参数验收

2026-12-21 · 工单 [04](../../issues/04-single-image-grayscale.md) 和 [15](../../issues/15-mixed-workflow.md)

## 本机与聊天注册

仓库版本提交为 `7b251fbf`。`npm run plugin:upgrade` 将本机插件从 `0.1.24` 升至 `0.1.25`，旧版备份在 `E:/LayerScene/.runtime/codex-plugin-backups/upgrade-WRkZFV/0.1.24`。`npm run plugin:check` 确认仓库、发布源和安装一致。

两个会话各自从宿主 `ALL_TOOLS` 中提取全部以 `mcp__layerscene__` 开头的实际名称，将 JSON 数组经标准输入传给 `npm run plugin:verify`。两次核对均匹配 20 个聊天工具，另有 7 个面板专用工具。

| 会话 | 参数核对结果 |
| --- | --- |
| 升级前已打开的主聊天 | 工具名称匹配，参数声明仍为缓存的早期版本。使用新增字段前需重开聊天或重启 Codex，再核对参数。 |
| 新加载 0.1.25 的子代理聊天 | `plugin:verify` 退出码为 0。`layerscene_component_observation` 支持 `action=probe`，下列六次调用均在这个会话完成。 |

## 宿主参数声明

- 单图 `instanceDetails`、`palette` 和系列 `instanceDetails` 显示为可选 `unknown`。工具描述列出了内部字段，末尾截于“填充 refe”。
- `ordinaryTexts[]` 直接显示 `placementId`、`controlId`、`condition`、`actionHint`、`restoreWhen`。`presentation`、`interactable` 显示为可选 `unknown`。
- `layerscene_batch_component_production.items[].target` 和 `layerscene_component_production.target` 均公开可选字符串 `productionListSha256` 和 `productionPlanDigest`。这两个工具仅核对声明，未执行制作。

## 实际调用

在宿主中调用 `layerscene_component_observation`，仅传 `action=probe` 和合成观察数据。六次调用均未传文件、画布或顶层 `target`。

两组有效样本的 `structuredContent` 均与预期保留字段逐项一致。表内每个实例依次列出 `placementId`、`presentation.grayscale`、`interactable`。

| 样本 | 单图 | 系列 | 普通文字 | 目标色与保护区数 |
| --- | --- | --- | --- | --- |
| [聊天离线核对状态和配色样本](../../../../test/editor/codex-plugin.test.js) | A 0.4 false | B 0.4 true | T 1 null | `#4b81bf`，1 |
| 独立合成 | S0 0 true、S1 1 null | R0 0 null、R1 0.875 false | W0 0 true、W1 0.625 false | `#Fabc08`，2 |

第二组还保留了 `controlId`、`condition`、`actionHint`、`restoreWhen`。单图和系列同时保留 `owner`、`ownerInstance`、`z`、`occlusion`、`completeness`、`progress`。单图 `palette` 的全部字段相符。

四组无效输入均返回 `isError: true`。单图灰度字符串 `invalid`、系列灰度 `-0.1`、文字灰度 `1.1` 分别提示“请核对 presentation.grayscale，重开聊天后重试。”单图 `palette.target` 为 `blue` 时提示“请核对 palette.target 的 #RRGGBB 色值，重开聊天后重试。”
