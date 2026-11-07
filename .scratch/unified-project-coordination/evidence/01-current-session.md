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

首轮接入与绑定相关复验 36/36 通过，退出 0。当时同步至集成分支 `65ba06539ecfe020d1f8dbe95464a005e4ce6ab4`，对应合并提交 `551e984cc0cba220efebb5548c0e9a3cb41425f2`。设计建议追加实现的同步及回归结果见下文。

## 设计建议追加实现与验证

空白工程从界面设计的现有要求草稿提交零图片文字建议。复用 `/suite-request`、`/api/suite-codex` 及原请求认证存储，`phase:'design-advice'` 不进入正式风格及范围批准路径。服务冻结当前页快照与要求，图片上限固定为 0，保存建议不修改图层。普通队列与当前聊天直接领取都使用相同文字建议协议。

TDD 先验证设计工作区缺少入口的红灯，再补齐按钮、planning 请求、回写及展示。提交后按钮持续禁用的问题由可观察按钮状态测试暴露并修正。普通队列测试先暴露旧整套协议仍要求正式风格原图，再补齐设计建议专用交付规则。空输入反馈、重复请求、受控原生当前聊天领取、原 callback、冷重开和拒绝编辑命令均有公开行为断言。

```text
node --test --test-concurrency=1 test/editor/current-session.test.js test/editor/suite-plan.test.js test/editor/workflow-workspace.test.js test/editor/host-routing.test.js test/bridge/current-session-delivery.test.js
```

107/107 通过，退出 0。协议文档更新并补充拒绝反馈验证后，`node --test --test-concurrency=1 test/editor/current-session.test.js` 27/27 通过，退出 0。

交付前已实际合入集成 `09d080b2e5a3a46c39b0c4240ad877bf73689ecf`，对应合并提交 `d731dca1a29090616506968da06f67af8805ebd6`。该次新增只有真实验收与批准材料；实现代码没有合并冲突。既有文件的 CRLF 保持原格式，`git -c core.whitespace=cr-at-eol diff --check` 检查本次差异。

## 真实零图片验收操作

产品地址 `http://127.0.0.1:4325/`，由主代理保存已打开工程后统一升级。以下操作只在独立专项工程执行，不消费任何图片预算。编辑器令牌、每职责 sessionToken 和 callback 明文只在私有进程中处理，不写入证据、工程或导出。

1. 在公开编辑器保存专项工程。读取公开工程状态确认当前无绑定；原生工具或只读原生索引核对当前聊天真实的宿主、Codex 项目和会话，不能从名称或工作目录猜测。主代理已核对的项目查询选择器为 `ab321b9f-c672-447a-87b3-13efdb30a346`，聊天选择器为 `01a1b40e-a7d4-7b20-9b74-a8a631366c26`，宿主 `local`；操作时再次核对其仍适用。
2. 工程尚未选择 Codex 项目时，直接调用 `POST /api/projects/:id/current-session/begin`，正文为 `confirmed:true`、`role:"planning"`、独立 `operationId` 和上述 `codexProjectId`。不需要编辑器的真实候选目录先可用；选择器本身不会发布项目选择。
3. 在真实当前聊天原样调用返回的 `open_in_codex` 参数，仅 `target:{type:"file",path:精确挑战文件}`，不传 `threadId` 或指定其他聊天。回执 `queued` 只证明宿主登记请求。
4. 调用 `POST /api/projects/:id/current-session/complete`，携带原 `operationId`、`confirmed:true`、当前真实 `threadId` 选择器与相同职责。只有原生核验通过才能返回 `ready`；单独保管仅首回返回的该职责 `sessionToken`。通过公开 `/conversations` 确认项目与首职责绑定已共同保存。
5. 对 `editing` 用另一 `operationId` 重复同一挑战及核验流程。两侧必须为同一真实宿主、项目和聊天。各自 binding/sessionToken 独立；不可把一侧凭据用于另一侧。
6. 分别提交 `POST /api/projects/:id/conversations/diagnostics`（`confirmed:true`、职责、稳定 `operationId`）。在对应 current-session 状态中定位原诊断，用该职责 `claim` 取得交接。诊断 `.../diagnostics/:operationId/instructions` 返回的固定 `code` 在真实聊天原样执行一次；公开查询须由 pending-native 变为 verified，HTTP callback 本身不构成宿主证据。
7. 设计职责从“界面设计”的页面需求步骤填写创作要求，点击“获取设计建议（零图片）”。公开提交为 `/suite-request` 的 `{phase:"design-advice",pageId,instructions}`，空白工程可用。服务冻结 `maxCalls:0`、`productionAuthorized:false`，沿原 `planning` 绑定及 `/api/suite-codex` 回写。`result` 仅包含原 `projectId`、`pageId`、`inputDigest` 和非空 `advice` 字符串；文字建议显示在同一设计工作区并随原请求保存。该路径诊断使用 `context:{kind:'suite-plan',pageId}`。
8. 组件职责从画布选择独立文字，提交 `/api/codex/requests` 的文案修改。通过相应职责 `current-session/claim` 领取；先核对完整交接文件 SHA-256，再沿原 callback 回写，保留原 requestId、targetThreadId、host 和冻结 context。文字结果应为 candidate，用户可在画布比较并采用；设计建议回写应为 applied。
9. 对两个原请求重复 `claim` 应为 `claimGranted:false`；不能重复业务或自动改走普通队列。使用另一职责令牌、错误项目或伪造身份应明确拒绝。保存并重新打开工程，核对设计建议、文字结果和两个绑定；两个工作区均显示同一工程主聊天，输入保留，可返回画布。
10. 记录公开请求号、绑定号、原生事件/回执标识、实际运行结果、保存修订及重开观察。私有认证明文不进入证据。图片生成、alpha 隔离及真实并行未调用，保持未验证。

## 待真实验收

主代理已为专项工程 `dc7daf79-1057-486a-8633-ed49b722933c` 取得同一真实主聊天的两职责接入，并完成 editing 原生诊断、文字候选回流、浏览器采用及返回画布。可核对[真实绑定](01-real-bindings.json)、[editing 诊断](01-real-editing-probe.json)、[文字回流](01-real-editing-return.json)和[画布截图](01-real-text-canvas.jpg)。

planning 诊断与设计建议的真实提交、领取、回流及保存重开仍由主代理继续验收。受控测试不能替代该真实链路。本任务未填写 `Resolution: completed`。空闲自动唤起属于任务 02。

## 设计建议草稿恢复验证

设计建议的待提交草稿按 `phase:'design-advice'` 恢复到原页界面设计，填回 `visual-requirements`，展示“零图片设计建议草稿已恢复”及原零调用边界。恢复期间不派发；“开始原操作”继续使用原草稿和原要求，提交后显示真实请求状态。同一页面其他设计建议记录不会替代当前恢复草稿的状态。普通 `pages/components` 的整套规划恢复路径继续适用。

真实页面模块测试先复现恢复后界面设计仍隐藏的红灯，再补齐按阶段恢复及原要求/状态展示。通过命令：

```text
node --test --test-concurrency=1 test/editor/pending-drafts.test.js test/editor/current-session.test.js test/editor/workflow-workspace.test.js
```

71/71 通过，退出 0。包含普通整套规划草稿恢复、双标签原请求一次派发、工程切换晚到保护、设计建议原操作与零图片边界、工作区草稿保留及返回画布。

本次交付已同步集成 `22df370a1716aef49649664c38f457536458561d`，对应合并提交 `2b4050f`，祖先检查通过。协议文档及其摘要保持当前版本，实际产品服务与真实浏览器恢复由主代理验收。
