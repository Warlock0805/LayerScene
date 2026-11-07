# 任务 01：当前聊天接入与双工作区验证

Status: ready-for-agent

## 实现与来源

实施分支 `codex/upc-01`，集成基线 `64463f8`。已读取任务规格、接手记录、方案核对与 ADR-0008。

只读核对 `current-session-integration` 工作树的五文件未提交成果，复用双职责当前聊天接入、锁内原生复核与对应测试。源工作树保持原样。停止保护提交 `01702a10` 由任务 10 整合。

本切片补齐：

- 无项目选择的工程可通过 `current-session/begin.codexProjectId` 冻结真实项目查询选择器；原生核验后把项目名称、项目选择与首职责绑定一起原子保存。查询选择器不构成身份证明；已有项目选择时禁止以此改变项目。
- 同一真实聊天的两个职责保存独立 binding、sessionToken、请求和 callback。原生核验、跨工程排他、副本历史来源隔离继续生效。
- 两个工作区显示同一“工程主聊天”及保存状态；查看管理、返回画布和切换不派发业务，设计草稿保留。
- 设计零图片页面建议与组件职责文字候选分别回流，采用文字候选、保存并冷重开后仍可追溯两个请求与绑定。

## 受控验证

测试边界采用规格已确认的工程公开请求、工程应用服务与浏览器行为。前端验证执行真实页面模块，浏览器边界使用既有替身。HTTP 服务由 `startTestServer` 使用 `listen(0)`，没有启动产品服务或浏览器。

TDD 切片：

1. 先复制原双职责测试，在当前基线得到双职责相关失败；复用原实现后 34/34 通过。首次普通沙箱运行因临时工程原子保存返回 `EPERM`，正常申请 escalation 后取得行为红灯与绿灯。
2. 新增双工作区共享状态测试，先因“界面设计聊天”与预期“工程主聊天”不符失败，补齐共享展示后通过。
3. 新增首次当前聊天接入测试，先因 `codexProjectId` 未被公开接口接受而返回 400，补齐原生核验后的原子发布后通过。覆盖无原生事件拒绝、首次落盘失败保持项目和绑定为空、重试原操作、真实项目名及保存冷重开。

相关回归：

```text
node --test --test-concurrency=1 test/editor/current-session.test.js test/editor/conversation-bindings.test.js test/editor/workflow-workspace.test.js test/editor/host-routing.test.js test/editor/local-codex-identity.test.js test/bridge/current-session-delivery.test.js
```

160/160 通过，退出 0。覆盖请求与令牌隔离、重复领取、原队列互斥、原生身份及精确文件核验、工作区导航、草稿和保存重开。

接入与绑定相关复验 36/36 通过，退出 0。交付同步已合入集成分支 `65ba06539ecfe020d1f8dbe95464a005e4ce6ab4`，对应合并提交 `551e984cc0cba220efebb5548c0e9a3cb41425f2`，包含专项样本批准与正式确认回执。相对实现提交 `8d50fa0`，`src/`、`public/`、`test/` 与 `test-support/` 无差异，原 160 项回归和 36 项复验仍适用；新增样本材料不触发产品执行。合并祖先检查及 `git diff --check` 通过。

## 真实零图片验收操作

产品地址 `http://127.0.0.1:4325/`，由主代理保存已打开工程后统一升级。以下操作只在独立专项工程执行，不消费任何图片预算。编辑器令牌、每职责 sessionToken 和 callback 明文只在私有进程中处理，不写入证据、工程或导出。

1. 在公开编辑器保存专项工程。读取公开工程状态确认当前无绑定；原生工具或只读原生索引核对当前聊天真实的宿主、Codex 项目和会话，不能从名称或工作目录猜测。主代理已核对的项目查询选择器为 `ab321b9f-c672-447a-87b3-13efdb30a346`，聊天选择器为 `01a1b40e-a7d4-7b20-9b74-a8a631366c26`，宿主 `local`；操作时再次核对其仍适用。
2. 工程尚未选择 Codex 项目时，直接调用 `POST /api/projects/:id/current-session/begin`，正文为 `confirmed:true`、`role:"planning"`、独立 `operationId` 和上述 `codexProjectId`。不需要编辑器的真实候选目录先可用；选择器本身不会发布项目选择。
3. 在真实当前聊天原样调用返回的 `open_in_codex` 参数，仅 `target:{type:"file",path:精确挑战文件}`，不传 `threadId` 或指定其他聊天。回执 `queued` 只证明宿主登记请求。
4. 调用 `POST /api/projects/:id/current-session/complete`，携带原 `operationId`、`confirmed:true`、当前真实 `threadId` 选择器与相同职责。只有原生核验通过才能返回 `ready`；单独保管仅首回返回的该职责 `sessionToken`。通过公开 `/conversations` 确认项目与首职责绑定已共同保存。
5. 对 `editing` 用另一 `operationId` 重复同一挑战及核验流程。两侧必须为同一真实宿主、项目和聊天。各自 binding/sessionToken 独立；不可把一侧凭据用于另一侧。
6. 分别提交 `POST /api/projects/:id/conversations/diagnostics`（`confirmed:true`、职责、稳定 `operationId`）。在对应 current-session 状态中定位原诊断，用该职责 `claim` 取得交接。诊断 `.../diagnostics/:operationId/instructions` 返回的固定 `code` 在真实聊天原样执行一次；公开查询须由 pending-native 变为 verified，HTTP callback 本身不构成宿主证据。
7. 设计职责可采用 `/suite-scope` → `/suite-request` 的 `phase:"pages"` 零图片页面建议路径；该既有入口需要工程已有正式风格，可在专项工程主动导入已有可追溯风格。提交前只确认页面规划，冻结 `maxCalls:0`、`productionAuthorized:false`。不为建立测试条件生成新图片。也可使用已有零图片只读规划入口，保留原输入与原请求。
8. 组件职责从画布选择独立文字，提交 `/api/codex/requests` 的文案修改。通过相应职责 `current-session/claim` 领取；先核对完整交接文件 SHA-256，再沿原 callback 回写，保留原 requestId、targetThreadId、host 和冻结 context。文字结果应为 candidate，用户可在画布比较并采用；设计建议回写应为 applied。
9. 对两个原请求重复 `claim` 应为 `claimGranted:false`；不能重复业务或自动改走普通队列。使用另一职责令牌、错误项目或伪造身份应明确拒绝。保存并重新打开工程，核对设计建议、文字结果和两个绑定；两个工作区均显示同一工程主聊天，输入保留，可返回画布。
10. 记录公开请求号、绑定号、原生事件/回执标识、实际运行结果、保存修订及重开观察。私有认证明文不进入证据。图片生成、alpha 隔离及真实并行未调用，保持未验证。

## 待真实验收

真实当前聊天的首次项目接入、两职责诊断与零图片回流、实际浏览器入口及反馈、保存重开由主代理执行。受控 160 项通过不等于以上真实路径已完成。本任务未填写 `Resolution: completed`。空闲自动唤起属于任务 02。
