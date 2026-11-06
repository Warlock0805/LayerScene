# 退役宿主管理操作与数据目录接入

## 归属与修复

数据目录接入核对宿主管理记录时，使用 `workspaceId` 识别 LayerScene 工程；该记录的 `projectId` 属于 Codex 项目。工程根内 `.host-operations` 的位置、或私有记录中匹配的 `initialization.projectFile` 用于核对数据根，再检查同根 `.purged-projects/<workspaceId>.json` 的真实退役回执。只有工程身份一致、`retired: true` 且 `state: purged` 才解除旧记录占用。

宿主管理操作的查询、领取、开始与回写在认证后检查原工程的永久删除回执，已失效操作返回 409。旧 `prepared`、投递状态及凭据字节保持原样。

## 指定数据目录的只读证据

真实阻塞记录为 `E:/LayerScene/.runtime/editor-projects/.host-operations/9220aaf67c8d67b8e9233f6d9c8cfbda050078bb07aa4604d5f9faafe624ea83.json`：

| 字段 | 已核对事实 |
| --- | --- |
| `kind` | `threads.create` |
| `operationId` | `39bde2e9-14aa-45b4-8a67-ee8b54e15082` |
| `workspaceId` | `035c7ac6-fba7-49ce-9693-41364cdbc907` |
| `projectId` | `ed5dcd3b-4390-4d60-969f-cdf5b98e8743`（Codex 项目） |
| `state` / `delivery.status` | `prepared` / `queued` |
| 工程回执 | 同根、同 `workspaceId`，`retired: true`、`state: purged` |

纯只读脚本 [trace-data-location-readonly.mjs](trace-data-location-readonly.mjs) 提取对应版本的原门禁及其依赖，只提供 `readFile`、`readdir`、`realpath`、`stat`、`lstat`，检查指定工程根和本机私有目录。其过程不启动服务、不选择目录、不改写记录或配置。

- [基线结果](data-location-retired-host-baseline.json)：提交 `40d7315` 的私有来源门禁通过，目标数据目录门禁因原宿主操作阻塞。
- [修复结果](data-location-retired-host-fixed.json)：相同真实目录和记录下，两个门禁均通过。

## 公开行为验证

独立临时工程通过公开 HTTP 创建原宿主操作、离线退役并冷启动；原操作的查询、领取、开始和回写均返回 409，记录字节保留。数据目录选择与冷启动覆盖本机连接单、根内宿主记录及私有宿主记录，错 `workspaceId`、未完整退役或不匹配回执继续阻止接入。

冻结代码 `846ba0c`（已合入最新聊天管理与验收修复）验证 `data-location.test.js`、`host-routing.test.js`、`fresh-project-baseline.test.js`、`management-recovery.test.js`：76 项通过、失败 0、跳过 0，32.85 秒。[完整通过记录](retired-host-operation-regression.log)

真实产品地址的数据目录选择、重启和后续创作由主代理验证；本记录不表示该外部操作已经执行。
