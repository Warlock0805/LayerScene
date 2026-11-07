# S02 当前会话直接交付

Status: ready-for-agent

**Resolution:** completed

## 公开模块

`src/bridge/current-session-delivery.js` 导出 `createCurrentSessionDelivery({directory, transport, now})`，返回异步的 `register`、`submit`、`claim` 和 `inspect`。

- `directory` 是服务端配置的独立私有绝对目录；`transport` 为既有队列；`now` 默认 `Date.now`。
- `register({operationId, scope, expiresAt})` 仅由已完成原生身份核验的服务调用。`scope` 严格包含 `projectId`、`bindingId`、`threadId`、`hostId` 和 `role`，职责取 `planning` 或 `editing`。首次返回安全会话记录及一次性明文 `token`；磁盘只保存 `tokenDigest`。原核验操作重放返回原会话、不续期、不重新发放凭据；同一操作或绑定的范围变化拒绝。
- `submit(envelope)` 按原 `requestId` 冻结路由。匹配已注册绑定时，核对 `context.projectId` 和 `conversation.bindingGeneration/targetThreadId/hostId/role` 以及顶层 `targetThreadId`；只保存直接交接。未配置直接会话的绑定沿既有队列。失败、过期和未知结果保留原路由，不自动重投。
- `claim({sessionId, token, requestId})` 核对原会话、有效期、原请求及冻结文件范围和摘要。首次返回 `claimGranted:true` 和 `handoff:{path,sha256}`；后续返回相同交接和 `claimGranted:false`。领取只取得原输入与原 callback，图片执行仍须原业务协议的单次直接许可。
- `inspect({sessionId?, requestId?})` 返回安全会话与路由摘要，排除正文、callback、认证摘要、交接路径和诊断执行代码。

## 持久化与诊断

会话与路由存于私有根目录的 `registry.json`。冻结交接固定为根目录直接子文件 `<requestId>.envelope.json`，内容为 `LAYERSCENE_REQUEST_JSON\n` 加冻结 JSON，普通业务保留原字段与原 callback。

`host-diagnostic` 交接复用既有 `diagnosticRunner`、`diagnosticProtocol` 和 `diagnosticExecution`。首次冻结固定 runner 后，接收回执包含安全的 `diagnosticMessage`，其公开代码不携带 callback 或 token。重复提交与重启按原输入摘要返回原交接及原 runner，不重新解析为另一版本。既有 `diagnostic-runner.mjs` 按绝对普通文件、摘要与协议核验，不依赖其父目录。

同进程串行队列与跨进程目录锁保护注册、路由和领取；普通文件在同目录写入、同步后原子替换。Windows 对同一次 rename 有界等待。目录或文件链接、硬链接、非普通文件和调用者路径参数均拒绝。异常退出留下的事务锁保留为待核对状态，有界等待后拒绝；模块不删除未知锁或重新派发。

## 验证

2026-11-07，Node.js v24.22.2，独立工作区执行 `node --test test/bridge/current-session-delivery.test.js`，12 项通过、0 失败、0 跳过。文件链接测试在已批准的独立工作区内执行；普通受限沙箱禁止创建测试链接时须使用允许创建该测试链接的验收进程。

覆盖原信封与 callback、重复提交仅一个交接文件、一次性注册凭据、同绑定范围冻结、直接与队列互斥、队列未知结果保留、重启幂等、三个独立 Node 进程并发领取仅一次许可、错误工程/目标/职责/令牌/过期拒绝、重放不同信封拒绝、安全摘要、交接篡改和文件/目录链接拒绝，以及诊断固定脚本交接。

替身 transport 仅证明模块交付和状态语义。真实原生身份、公开服务接入、当前聊天零图片回流和生产图片流程由后续集成阶段分别验收。
