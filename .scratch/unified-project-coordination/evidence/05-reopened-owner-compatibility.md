# 宿主重开后原执行者的原生线程接续

日期：2026-11-07。实施基线：`codex/unified-project-coordination@b5f84a32d50cd6a3a963fee9311b3ca892072c55`。隔离分支：`codex/upc-reopen-resume-fix`。

## 行为与根因

原宿主重开后，`collaboration.list_agents` 的内存 registry 不包含 `/root/runtime_amber_image`，但原生 child `01a1b4c6-01e4-7c83-a7d7-7509b377bc4f` 及历史仍存在。原核验器只采信 `list_agents`，因而不能证明同一原执行者已结束；失败回写返回 409 后，任务中心的持久核对状态仍停在 `awaiting_owner_check`。

恢复核对现在支持两个经过独立原生核验的通道。`list_agents` 保持原契约；宿主重开后的兼容通道核对原 root 的实际 `spawn_agent` 调用及同 call/turn 返回、child 索引和 `session_meta` 的 parent/agent_path、同一工程归属，以及本挑战窗口内实际 `codex_app.read_thread` 的完整返回。最后一回合必须 completed，并与 child 最新原生回合一致。

兼容证明返回的 `ownerContinuation` 指定 `collaboration.followup_task` 的原 canonical target，原生 child 身份保存在核验证据中；runId、callback、图锁、冻结输入与预算保持原契约。两种证明共用同一持久发放记录；并发或冷重开不重复授予。当前候选的受限审核、过期锁官方恢复、明确暂停与未知调用门禁继续沿原路径生效。核验失败持久显示具体 `blocked`，仍允许沿同一次挑战补充真实证明。

## 红绿验证

测试边界为 `createLocalCodexIdentity.verifyTaskRecovery` 原生适配器与原请求认证 callback/任务恢复公开 HTTP，使用临时工程和 `listen(0)`。未启动独立 Codex 环境。

1. `node --test --test-name-pattern="宿主重开丢失" test/editor/task-recovery-native.test.js`
   - 修改前：`undefined !== 'completed'`。
   - 修改后：通过；改写工具返回、缺少原 spawn、父子来源冲突、读取其他 child、旧 completed 后出现新回合均拒绝。
2. `node --test --test-name-pattern="原生核验失败持久" test/editor/task-continuation.test.js`
   - 修改前：`awaiting_owner_check !== blocked`。
   - 修改后：通过；409 后公开摘要与冷重开均显示 blocked，同一次挑战及预算保持。
3. `node --test --test-name-pattern="两种原生证明竞争" test/editor/task-continuation.test.js`
   - 修改前：`collaboration.followup_task !== codex_app.send_message_to_thread`。
   - 修改后：通过；只发放一次原 child 接续，竞争回写、冷重开均不再发放，原 owner 与批准不变。

相关恢复回归：

```text
node --test test/editor/task-recovery-native.test.js test/editor/task-continuation.test.js test/editor/task-recovery.test.js test/editor/generation-recovery-http.test.js test/task-recovery-queue.test.js
tests 61 / pass 61 / fail 0
```

身份、探测与队列兼容回归：

```text
node --test test/editor/task-recovery-native.test.js test/editor/local-codex-identity.test.js test/editor/local-codex-probe.test.js test/task-recovery-queue.test.js
tests 60 / pass 60 / fail 0
```

交付前同步 `codex/unified-project-coordination`，尖端仍为 `b5f84a32d50cd6a3a963fee9311b3ca892072c55`（`Already up to date`）。同步后再次运行新增四项专项，`tests 4 / pass 4 / fail 0`；`git diff --check` 通过。冻结 `resources/` 没有本轮改动。

Windows 沙箱内 HTTP 测试出现 `connect EACCES` 时，改用允许审批的普通 Node 路径执行同一临时测试；未调整账户、隔离或产品端口。

## 指定原生记录的只读兼容核对

仅查询原 root `01a1b40e-a7d4-7b20-9b74-a8a631366c26` 与上述原 child 的精确本机索引及原生日志；不扫描聊天目录。核对结果：

- 原 root 的 `spawn_agent`：`call_d35470bf40d54339b56dde80580bd2b2`，原 turn `01a1b40e-af10-7ad1-a63f-ebca7d399577`，参数 `task_name=runtime_amber_image`、`fork_turns=none`，同次返回 `/root/runtime_amber_image`。
- child 的索引 `source.subagent.thread_spawn` 与原始 `session_meta` 均记录同一 parent 与 agent_path。
- 原 root 已发生的 `read_thread`：`exec-ae54b79a-b2cd-42c8-88e5-abd797780c51`，原 turn `01a1b521-0d9b-7be1-a3ca-d49e6f7888f1`；原 child 的最后 turn `01a1b4d4-b286-77e2-abff-366dfda894e8` 为 completed。
- 独立只读兼容探针返回 `verified:true`，精确原 child 为 `01a1b4c6-01e4-7c83-a7d7-7509b377bc4f`。实际接续使用其原 canonical 协作通道。

该探针只验证既有原生记录与适配结构，使用独立输入，不发放正式恢复授权。正式同一次挑战的回写、一次实际接续、原 owner 官方恢复和候选审核由 root 执行并另行取证。图片调用为 0；本轮未操作正式工程数据、callback、owner、原 PNG、产品服务或浏览器。

## 接续字段与边界

原主聊天在本次挑战窗口实际读取原 child，参数固定为 `{hostId:"local",threadId:原child,turnLimit:1,includeOutputs:false}`，可以附加 `maxOutputCharsPerItem`。沿原 `execution-reconcile` 回写的 proof 为：

```text
{operationId:原挑战,digest:原摘要,tool:"codex_app.read_thread",threadId:原child,toolResult:同一次完整工具对象,callId:本次原生mcpToolCall标识}
```

省略 `callId` 时必须只有一个完整匹配的原生调用；重复读取得到相同对象时须使用精确 `callId` 消除歧义。服务只读取指定 root/child 的原生日志，root 全量读取上限 64 MiB，child 来源头部上限 128 KiB；缺失、超限、归档、关系冲突或结构漂移均安全拒绝。

只有直接 `application.ownerContinuation` 才允许按其原 canonical target 唤起一次原执行者。响应丢失或接收未知保持原记录并核对，不更换通道重发。该接续不授予图片调用；原 advance 的唯一直接许可、预算与审核门禁继续有效。

## MCP 工具包装兼容

集成 `4b1c76d` 后，真实 `functions` 工具对象为 `{content,isError:false}`，原生历史持久化对象为 `{content,structuredContent:null,_meta:null}`。适配器仅将 `isError:false` 与缺省、两个可选字段的 null 与缺省视为等价；完整 content 以及非 null 的 structuredContent、_meta 保持逐值一致，错误标记 true、未知字段和内容变化均拒绝。

新增真实形状测试修改前为 `undefined !== completed`，修改后通过。命令 `node --test test/editor/task-recovery-native.test.js test/editor/local-codex-identity.test.js test/editor/local-codex-probe.test.js`：`tests 59 / pass 59 / fail 0`。本次原生 read 的精确标识为 `exec-cd088331-df56-4e6a-a459-95d7472f93fa`；两次 read 的完整持久结果相同，选择器仍须精确 callId。本轮仅修复本机适配器、对应测试和本证据，不执行正式恢复回写。

## 原生 v2 协作通道

root 在 08:59:26Z 沿原挑战取得直接接续授权，实际 `codex_app.send_message_to_thread` 返回明确拒绝：`direct app-server input is not allowed for multi-agent v2 sub-agents`。该结果证明此工具不支持原生 v2 子执行者，不能将结构兼容探针当作实际发送验收。

实际 `read_thread` 已加载同一原 child，随后原 canonical 在 `list_agents` 中呈 `pending_init`。root 核对原 child idle、原 completed 回合及没有本次入站后，沿同一已发放授权用 `collaboration.followup_task` 接续一次原 canonical；工具接受仅表示接续已提交。之后只读索引出现原 child 的新 `inProgress` 回合 `01a1b53e-69db-73c2-9d96-bfc2533b5e84`，业务审核结果仍由 root 另行验收。原生 source 继续记录原 parent 和 canonical，没有创建替代 owner。

适配器现对 read 证明统一返回原 `collaboration.followup_task`；队列协议要求 read 加载同 child 后核对 canonical 可见，接收未知保持原记录。原生通道红测先观察 `send_message_to_thread` 与预期 `followup_task` 不符，队列红测先观察到不支持的工具指令；修复后原生/队列 3/3、公开 HTTP 接续与幂等 3/3 通过。本轮图片调用 0，未向正式 child 发送消息或回写正式 callback。
