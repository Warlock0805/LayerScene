# 接收聊天身份契约核对

核对日期：2026-11-05。对象为当前已安装客户端与首次手动绑定所需的接收身份。仅只读核实，未打开新聊天、发送消息或调用图片。

## 支持契约

[官方 Commands 文档](https://learn.chatgpt.com/docs/reference/commands#deep-links)声明 `codex://threads/new?prompt=<编码文本>` 打开新聊天并设置输入框内容，不自动发送。`path` 是本地工作目录，不能代替稳定项目归属。官方页面读取日期为本报告日期。实际打开、切换项目后预填保留、手动发送及回写尚未实测。

## 安装产物只读核对

当前目标：`C:/Program Files/WindowsApps/OpenAI.Codex_26.1013.4894.0_x64__2p2nqsd0c76g0/app/resources/app.asar`。本轮 REA 完整归档身份仍为 `bbec1d64e135b718a154b31655bb8ad9a39472bac1b2cabba991a9d97a339dd8`，父证据 `ev_71fb82c3871499a76b10d87291b2e7bf8d97bdd95736fde14b4d44123395dd05`，摘要证据 `ev_3e3fc82e874a1fe8325649a53f8553b3c0d0f4f40762c4bf299e93d887c064ca`。选择 `package.json` 进行静态分析，未执行归档代码。其余源码关系不据此视为已分析；归档中的八项原生文件摘要矛盾仍保留为不可信观察，不用于本结论。

随后定点读取已有研究明确定位的 `.vite/build/main-C4DYk222.js`，内容 SHA-256 为 `c8a2af504b21314fa6a64ad1b4ec83dbad80033ede902caf9978fd9c74a2c175`，与 ASAR 声明摘要一致。以下为解码后字符偏移，均为静态事实：

| 入口 | 偏移 | 核对结果 |
| --- | --- | --- |
| `Poe` 签名分发 | 310154–311100 附近 | `taskProject/list` 签署环境与目录；`taskProject/assign` 签署变更后的归属；`taskWorkspace/prepare` 签署工作区准备；`browser/access` 签署浏览器允许值。 |
| `c1e` | 3542875 | 项目目录返回环境、项目、名称与根路径，未包含接收聊天身份。 |
| `l1e` | 3543207 | `taskProject/assign` 核对聊天执行环境后实际调用 `setMembership`，属于归属修改，不能作为只读接收身份查询。 |
| `readLocalWorkBrowserAccess` | 3599142 | 返回浏览器访问许可，不能证明接收聊天的项目归属。 |
| `callDynamicAppTool` | 3596402 | 工具执行依赖真实宿主及聊天调用上下文；通用结果未在上述签名分发中签署。 |

另定点读取当前安装目录 `app/resources/plugins/openai-bundled/plugins/codex-app-tools/server.mjs` 第24845行附近：包装器从执行器元数据获取真实 `threadId`，并传递 `turnId`、`callId` 等调用信息。不能编造这些字段，不能借用当前开发聊天替代接收聊天，也不能将当前会话中的工具能力当作外部 LayerScene 服务的通用接入。

## 对实现及验证的影响

目前未建立接收聊天可交回、普通启动的 LayerScene 可独立验证的宿主、项目、聊天及本次操作身份契约。上述有限范围的核对不能证明其他入口绝对不存在。

实现保留独立的可信身份验证边界。生产没有可用验证适配时明确保持未绑定；持有连接单凭据、消息中的项目或聊天字段及模拟签名均不能补足真实身份。受控测试使用独立临时密钥和真实 HTTP、文件验证产品状态机，其结论不替代客户端接入。

真实验证需先有可执行的可信接收身份适配，再按最小范围确认打开、手动发送及回写。只验证预填时应明确仅取得该环节证据。
