# 单文字真实回流与持久化

日期：2026-11-10。集成分支 `codex/open-tasks-integration-20261110`；产品源码 `3c19afad9c88a7c5e0dc433562736d7a8fc733ba`。工程 `4097515c-3aca-4862-b3d5-45cd7a7c2ddf`，统一入口 `http://127.0.0.1:4325/`。

## 身份与授权

用户明确批准额外一次原操作身份续期并确认已重载插件。原操作 `candidate-main-zero-20261110-01a1c4c5`、候选主聊天 `01a1c4c5-8897-7e72-88d6-7a0f28e1bea6`、双职责独立绑定保持。精确挑战 `ea325f8c-a215-4470-99db-b6fc51ee024c.json` 经该聊天调用原生 `open_in_codex`；root 在产品原入口核验保存，实际显示连接续期已保存。[状态](candidate-renewal-status-01.json)为 ready、未过期；[预检](target-text-preflight-04.response.json)为 ready:true。原4次身份准备及此前审批拒绝保留历史，额外授权单独计1/1。

真实插件重载后 [读取](plugin-read-target-03.json)成功取得 revision117、同工程/页面/文字及 component-production 职责。`hostIdentity:unverified` 是插件工具自身声明；真实宿主身份另由原生核验、当前会话保存及上述预检证明，不改写该字段。

## 唯一原请求

仅一次调用真实 `layerscene_submit_text_edit`，原请求 `u02-zero-text-20261110-4097515c-01`。修改范围仅页面 `1b9e81e7-0a99-4001-adee-c2859942057a`、实例 `b19c89ce-7206-47ba-a5d3-8f7b6b1fe3df` 的“原始文字”→“已回流文字”。[提交](zero-text-01.submit.json)之后原聊天单次领取成功；接收者未保留 handoff 路径而停止，服务记录 [response-timeout](zero-text-01.timeout.json)。root 只提供原文件精确路径继续原请求，未重新领取或派发，未增加聊天、诊断或图片。

原聊天随后沿原认证回写 HTTP200，状态 completed，候选 `6ee86362-49f7-479b-a07b-74562fd5e856`，回写响应 `1689613d-f637-451b-8f5d-5452f33ec9a0`，见[真实完成结果](zero-text-01.completed.json)。实际 native turn 为 `01a1c601-5ed0-7d40-8e18-3b4f1bc9413e` 与同原请求补路径继续的 `01a1c606-e493-7ec1-bfba-fb7d33cf9c2d`。未知期间只查询该原标识，迟到回流恢复同一结果。

## 本地采用与冷重开

在真实完整编辑器选择授权文字→组件制作→当前对象候选，显示待采用，点击“在原位置预览”并核对。随后明确点击“采用此候选”，显示已采用；返回当前显示及画布，属性内容为“已回流文字”。点击保存工程后显示工程已保存。

保存前后[磁盘对比](zero-text-01.adoption-check.json)：revision117→119，顶层变化仅 revision、pages、instanceEditing、targetVersions。页面内容的唯一差异为指定实例的 content；位置24/24、尺寸240×80、旋转0及原样式保持。原奖励工程 revision105，SHA256 `f18f976330cbcdc92744b6d72a2c3bcc5038548a42befbe5ee41d9e256ac8712` 保持。

保存后停止已核对身份的本轮产品PID54004，同地址冷启动PID13452，见[服务记录](product-restart-08.json)。浏览器重载自动打开同一工程，选择原文字，属性仍为“已回流文字”。[冷重开对比](zero-text-01.cold-check.json)确认磁盘原字节完全一致、同 requestId 记录仅1条。真实插件[再次读取](zero-text-01.live-target.json)返回 revision119 及相同已采用内容。

截图：[候选预览](zero-text-live/preview.png)、[采用保存](zero-text-live/adopted.png)、[冷重开](zero-text-live/cold-reopened.png)。运行完整工程快照仅留本地 zero-text-live 目录，含原运行记录，不作为公开提交附件。

## 验收边界

本次证明真实 MCP 工具、原生主聊天领取/回写、本地浏览器候选采用及冷重开持久化；提交实际由 MCP 工具调用，未取得真实 MCP Apps 面板操作证据。当前可观察 MCP Apps tabs 为空，已请用户打开“叠境”面板。不能用普通IAB画布、受控父窗口桥或资源HTML代替实际插件面板；U02保持开放，W07仍等待完整同任务插件能力。

累计新主聊天2/2、原身份准备4/4、额外身份续期1/1、资料诊断2/2、文字候选1/1、图片0；原批准和失败历史沿[账本](zero-image-authorization.json)保留。本条单文字链不满足P12的同链清洁配置、项目更换后原草稿重审等独立缺项，也不替代任何真实图片与视觉质量验收。

## 当前资料版本

单文字原请求结束后，docs/codex-editing.md已同步工程主聊天及当前对象修订入口；原信封和两条诊断继续保留旧冻结摘要。新文档SHA699e7c08f424d22fee041d2766e41dde2333fa44582d30461ab1b0cba8d3f2ed。[后续预检](target-text-preflight-05.response.json)实际ready:false，仅宿主资料新版本待核对，当前身份与原回流结果保持。没有投递新诊断；未来业务需取得适用范围后核对当前摘要，详见[版本边界](protocol-document-version.json)。
