# 当前聊天原生身份适配

Status: ready-for-agent
**Resolution:** completed

## 接口

`createLocalCodexIdentity` 新增绝对路径选项 `currentSessionDirectory`，专用于当前聊天挑战文件，以及 `currentSessionMessageDirectory`，专用于当前聊天交付文件；调用方单独配置这两个目录与 `messageDirectory`。当前服务配置分别采用当前会话私有目录下的 `challenges` 与 `delivery` 子目录。

新增 `verifyCurrentSession({proof, challenge})`。`proof.threadId`、`proof.projectId` 仅选择本机索引记录；`proof.host` 若提供则必须为 `local`。调用方必须从服务私有记录取出已签发并冻结的完整 `challenge`：

```js
{
  mode: 'current-session-open-v1',
  operationId: '服务签发的操作 ID',
  digest: '冻结输入摘要',
  createdAt: 1000,
  expiresAt: 4000,
  expectedHost: 'local',
  expectedProject: 'Codex 项目 ID',
  artifact: {path: '绝对文件路径', sha256: '64 位小写十六进制摘要'}
}
```

`expectedProject` 也支持 `{projectId, host}`；提供的 `host` 必须为 `local`。时间使用毫秒时间戳，`createdAt < expiresAt`，当前时间处于闭区间内。挑战文件必须为配置目录的直接子文件，大小不超过 8 MiB，通过普通文件、非符号链接、真实路径及 SHA-256 检查。文件内容由服务签发和冻结，适配器不根据客户端声明重新生成挑战或范围。

适配器复用 `inspectThread` 独立核对限定线程、未归档状态、实际项目根及本机宿主。只读取对应线程、对应时间窗的原生 `mcpToolCall`：

- `server: 'codex_app'`、`tool: 'open_in_codex'`、`type: 'mcpToolCall'`、`status: 'completed'`、`error: null`。
- `arguments` 只包含 `target`；`target` 只包含 `type: 'file'` 及与挑战完全一致的 `path`，省略 `threadId`。
- 独立保留索引 `item_id`、原生调用 `item.id` 和索引 `turn_id`，三者均需为非空字符串；不假定两个调用标识相等。
- `durationMs` 必须有限且非负，保守要求索引时间加时长仍处于已发生的挑战时间窗内。
- `result.content` 为单个 `text` 块，文本解析为 `{status: 'queued' | 'opened', threadId}`；线程须与实际线程相同。若有 `structuredContent`，其状态、线程和字段必须一致。未知结果字段、错误、重复或冲突回执安全返回 `null`。

成功返回 `operationId`、`digest`、实际宿主与项目/线程身份，以及 `nativeEvidence`：`source`、`nativeProjectId`、`itemId`、`callId`、`turnId`、`receivedAt`、`eventType`、`receiptStatus`。证据中不返回聊天正文、文件正文或令牌。`queued` 只证明宿主接受当前聊天的面板请求；文件实际显示、业务批准和生成许可分别验收。失配、缺失记录、文件变化或不兼容索引结构返回 `null`。

原 `verifyIdentity` 规则保持。客户端 `toolResult`、`verified` 等字段不参与核验。一次性消费、会话持久化、HTTP 输入白名单、范围冻结及重放拒绝由上层服务维护；适配器为只读核验，同一有效挑战可由服务主动复核。

## 宿主探测接续

`verifyProbe({proof, challenge})` 在存在 `challenge.currentSessionChallenge` 时，先用同一 `proof` 调用 `verifyCurrentSession` 复核原挑战，再核对探测自身的操作/摘要、有效期、`expectedHost: 'local'` 及 `expectedProject`。成功后继续原有实际脚本、文件、命令、工具输出与图片块检查。其他情况沿用原 `verifyIdentity` 路径。

`currentSessionChallenge` 必须由可信服务从活动会话私有记录提供，HTTP 回调不得覆盖、复制或签发该字段。探测不接受客户端传入的身份成功对象，也不以任意工具输出代替原生证据。原挑战文件、窗口和索引证据仍必须有效。

`local-runner-v1` 探测交付文件按身份路径选择受限目录：已通过原挑战复核的当前聊天探测，只接受 `currentSessionMessageDirectory` 的直接子文件；未配置该目录时返回 `null`。其他探测沿用 `messageDirectory`，两个目录之间不回退。选定目录必须为普通目录，交付文件与 runner 仍须通过原有绝对路径、普通文件、摘要、marker、操作/线程/输入/有效期检查。交付格式保持 `${requestId}.envelope.json`，runner 本身不依赖父目录。

## 验证

2026-11-07，Node v24.22.2，独立工作区执行：

```text
node --test test/editor/local-codex-identity.test.js test/editor/local-codex-probe.test.js
57 tests / 57 pass / 0 fail
git diff --check
```

测试全部使用临时隔离 SQLite、挑战文件与 rollout 夹具，覆盖真实已观察结构的成功核验、`opened` 一致回执、客户端伪造、错线程、显式指定线程、错项目/宿主、过期/未来时间、文件变更、目录越界、重复/冲突回执、错误与结构漂移，以及无入站用户消息的当前聊天探测和原探测回归。探测交付覆盖两种正确目录、双向错目录、未配置当前目录及非绝对/非目录拒绝。实际服务接入、面板请求和零图片回流由 S03 验收。
