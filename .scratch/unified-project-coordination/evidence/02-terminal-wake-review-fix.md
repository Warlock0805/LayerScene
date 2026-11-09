# 02/05：原请求状态 GET 显式选择器校验

软件基线与已同步集成：`ce8f6450c662c8aa8721b79c3edfe0d28049de14`。实施分支：`codex/upc-terminal-wake-review-fix`。独立工作树：`E:/LayerScene/.scratch/worktrees/upc-terminal-wake-review-fix`；开始时工作树干净，分支与 HEAD 均匹配上述记录。

审查依据：[迟到通知终态门禁审查](review-terminal-wake-initial.md)，Standards 0 项、Spec 1 项 P2。新 GET 的三个选择器必须显式给出；遗漏 `role` 沿原操作职责查询属于接口确定性约束缺失。

## 当前行为

`GET /api/projects/:projectId/current-session/request-status` 只接受 `operationId`、`role`、`requestId`。三字段均须存在且包含非空白内容；缺失、空值、空白值、额外字段、重复字段和 query 凭据返回 HTTP 400。认证仍使用原受限 Bearer。

生产修改仅在 `src/editor/server.js` 新 GET 路由加入一行校验。原 POST claim 保留省略 `role` 时采用原操作职责的兼容行为。合法 GET 继续返回原最小状态，并保持纯读。

## 实际红绿证据

应用 `C:/Users/Administrator/.codex/skills/tdd/SKILL.md`，测试边界为已指定的公开 HTTP 接口。使用现有隔离 fixture、普通 Node、独立临时目录及 `listen(0)`。进程的 `TEMP/TMP` 指向本工作树 `.scratch/terminal-wake-review-test-tmp`。

先只新增最小缺 `role` 用例，再实际运行：

```text
node --test --test-name-pattern="原请求状态GET要求显式职责选择器" test/editor/current-session.test.js
```

默认 sandbox 首次在本机临时服务连接阶段得到 `connect EACCES`，尚未到目标断言；按普通 Node 的审批执行路径重跑。修复前 **0/1 通过**，断言 `新GET缺少role必须拒绝，不沿原操作默认职责查询`，实际 HTTP **200**、期望 **400**，总耗时 442.74 ms。加入路由必填校验后，同命令 **1/1 通过**，总耗时 423.64 ms。

随后增加公开边界回归，核对三字段分别缺失、空字符串、空白字符串，以及三个重复选择器、额外字段、query 凭据；合法 GET 返回 `claimable:true/claimed:false`，拒绝请求前后工程和私有会话文件逐文件 SHA-256 一致。最终使用缺少 `role` 的原 Bearer POST claim，得到 HTTP 200、`claimGranted:true`，后续合法 GET 返回已领取。

```text
node --test --test-name-pattern="原请求状态GET" test/editor/current-session.test.js
```

结果：**2/2 通过**，592.97 ms。

## 相关复验

```text
node --test test/editor/current-session.test.js
```

结果：**61/61 通过**，14.65 秒。覆盖本次新 GET 边界、普通活跃唯一领取、诊断 verified 与业务 completed/failed/unknown 的迟到通知停止、GET 到 claim 之间终结、发送前终结、持久状态优先、冷读不打开工程、纯读快照、错身份与过期、旧请求认证，以及活跃制作接续和已授权的 unknown/failed 零图片协调恢复。

恢复交付仍按自身 delivery、冻结 context 和 checkpoint 领取；原 unknown/failed 保持原状态，原业务与伪造接续关闭；制作接续仍随原活跃状态关闭。

```text
node --test --test-name-pattern="一次继续先向原聊天|原callback只接受原生|原请求未知即使" test/editor/task-continuation.test.js
```

结果：**3/3 通过**，3.12 秒。覆盖一次原聊天零图片核对、精确原 owner 原生核验与未知请求不能绕过恢复门禁。

交付前执行 `git merge codex/unified-project-coordination`，结果 `Already up to date.`，集成引用为上述 `ce8f6450c662c8aa8721b79c3edfe0d28049de14`。`git diff --check` 通过；项目中文提交钩子保留启用。

## 验证边界

本轮为隔离软件验证，新增实际图片调用 **0**。产品服务与真实工程验收由主代理维护，真实宿主历史队列处理及合格透明补缺未由上述测试证明。原 [100/100 与 owner 3/3 证据](02-terminal-wake-fix.md) 保留其原范围；本轮仅运行上述相关复验。任务仍为 **8/10**，任务 **07、06** 保持开放。
