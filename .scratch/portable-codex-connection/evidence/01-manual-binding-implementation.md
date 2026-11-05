# 项目与规划聊天手动绑定实现与受控验证

日期：2026-11-05。基线：集成分支 `codex/portable-codex-connection` 的 `025148c025b5732948239c44b4e28bd3dbfa7887`。

## 交付行为

顶部“项目与聊天”内提供“绑定项目”。首次点击只说明，再次点击才保存本机私有连接单并请求系统打开 `codex://threads/new?prompt=…`。链接只有连接单路径、摘要和初始化说明；回写凭据只在本机私有文件中。用户在Codex选择项目，核对切换后说明完整并手动发送。系统接受链接不代表预填保留、用户已发送或工程已绑定。

连接单冻结工程、规划角色、原操作、资料摘要、有效期、数据根、预期项目和绑定代次。重复点击、多标签和服务重建查询原单，未知结果不再次打开。确定打开失败可停止原单，修复客户端后重新执行两次点击。后台轮询保留首次说明。

接收侧回写先核对原单凭据、工程、摘要和操作，再经服务配置的可信宿主验证适配器核验原生证明。正文自报身份、用户确认和回写凭据均不构成可信身份。工程项目与规划聊天在同一工程文件中原子保存；保存失败保全已核验结果并回滚未发布的内存绑定，重开仅保存原结果。重复结果幂等，冲突、取消后晚到、跨工程、过期和旧代次均不能覆盖当前绑定。独立副本保持自己的空绑定，拒绝接管历史来源聊天。

本机 `.connection-orders` 参与数据位置安全检查；待回写或待保存结果阻止目录迁移与切换。工程备份不携带这些连接单及凭据。已有规划聊天记录独立显示“已保存、待核对”；仅记录存在不返回本次可信绑定成功。

首次未绑定业务预检保留输入、来源和预算，并提示完成绑定后单独开始。预检不打开客户端、刷新目录、投递开发控制聊天、建立业务任务或增加图片批准。局部修改预检没有派发时保持输入可再次明确开始；绑定完成及返回不自动派发。

## 服务契约

| 入口 | 行为 |
| --- | --- |
| `GET /api/projects/:id/manual-binding` | 查询本工程原单、绑定与核验状态，以及工程元数据 |
| `POST /api/projects/:id/manual-binding/begin`，`{confirmed:true}` | 再次明确点击后保存或复用原单并请求系统打开；重复请求不重开 |
| `POST /api/projects/:id/manual-binding/retry`，`{}` | 仅保存原 `pending-save` 核验结果 |
| `POST /api/projects/:id/manual-binding/cancel`，`{}` | 停止本原单；已有待保存核验结果必须先保存 |
| `POST /api/manual-binding/:operationId/result` | 使用私有单内Bearer凭据回写 `{projectId,operationId,digest,proof}`；凭据不替代身份证明 |

状态返回包含 `bound`、`savedBinding`、`bindingStatus`、`operation`、`identityVerification`、`message` 和 `project`。`bindingStatus` 为 `unbound`、`saved-unverified` 或 `verified`；客户端当前可用性仍须另行核对。连接单状态与绑定状态分别展示。

`createEditorServer` 的 `bindingOptions` 提供外部边界：`privateDirectory`、`openClient(url)`、`verifyIdentity({proof,challenge})`、`now()`、`ttlMs`。验证适配器必须在本机服务中配置可信来源，不接受HTTP正文选择信任根。`challenge` 包含工程、原操作、摘要和期限；成功结果必须含 `operationId,digest,host,projectId,projectName,threadId,threadTitle`。其中 `projectId` 是真实Codex项目，回写正文的 `projectId` 是LayerScene工程。

## 验证证据

采用已确认的真实编辑器模块、HTTP和临时持久数据边界。全部工程、素材与故障注入均在独立临时目录；HTTP使用 `listen(0)`。浏览器执行真实模块，客户端打开及原生接收返回使用受控替代。受控可信边界使用测试专用Ed25519签名和独立验签；该测试密钥和证明不接入产品。

按TDD红绿切片验证：缺失绑定入口、取消后晚回写、待保存结果替换、待回写迁移、来源聊天接管、打开结果未知、后台轮询覆盖首次说明、旧记录冒充可信绑定等断言均先观察失败，再实现对应保护。

- 相关回归命令：`node --test test/editor/manual-binding.test.js test/editor/host-routing.test.js test/editor/conversation-bindings.test.js test/editor/data-migration.test.js test/editor/data-location.test.js test/editor/codex-editing.test.js`，101项通过。
- 其中手动绑定专项12项通过，包含“旧绑定记录待核对”及“首次说明轮询保留”。
- 原有首次项目目录弹窗并自动继续业务的断言已按当前规格改为明确绑定与单独开始；已有选定项目的既有路由、候选、延迟返回和工程作用域仍保留回归。

普通Windows沙箱中的临时工程原子保存返回 `EPERM`，测试改由平台已批准的普通Node进程执行。没有启动Codex、独立沙箱或固定产品服务。

## 实际支持与验证限制

已有官方契约与安装版证据支持新聊天链接的打开与预填语义，参见 [选定项目聊天研究](01-selected-project-chat-creation.md)及[现有客户端桥接研究](01-native-client-bridge-findings.md)。本实现不把目录签名或未签名工具正文当作实际接收聊天证明。

当前尚无已核实且可供外部LayerScene服务验证的实际接收聊天身份契约。产品默认没有配置 `verifyIdentity`，回写返回具体503限制并保持未绑定。受控测试证明的是信任边界、状态机、HTTP及持久保存行为，不证明真实客户端已完成身份回写。

未真实打开新聊天链接、核对实际预填、切换Codex项目、手动发送、取得接收聊天原生身份或回写。未真实建聊、生图、变更客户端配置或安装插件。固定产品地址的实际页面验收由主代理维护，本证据不声明该项通过。

后续真实验证最小范围：保持现有客户端及固定产品地址，在一个明确测试工程中仅打开一次预填草稿，由用户选择一个明确Codex项目并手动发送一次连接初始化；不分析、不制作、不生图。必须先取得可由本机服务验证的接收身份契约及信任来源。身份缺口未解决时，只能核对实际打开/预填和安全失败，不能将该验证记录为真实绑定成功。任务01不增加完成Resolution。
