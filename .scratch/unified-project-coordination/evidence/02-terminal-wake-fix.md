# 02/05：迟到唤醒的终态门禁与限定状态核对

软件基线：`b2724c94dadd2275cf1c3bfe575cd508bddc0731`。实施分支：`codex/upc-terminal-wake-fix`。已同步集成保护基线：`e37d5d7579d5bc21b62cf8364868468ee038cc59`。

本记录覆盖隔离软件验证。测试使用普通 Node、独立临时目录与 `listen(0)` 服务；图片调用为 0。产品服务、真实工程、批准、冻结工作流、历史通知和原返回的验收由主代理独立记录。

## 最终行为

- 发送通知前核对原请求权威状态；宿主可用性核对后再次决定并同步启动发送。已领取或已结束的普通业务、诊断不再发送；可用性核对期间终结时记为 `wake.status=suppressed`。
- 新通知保留原 `currentSessionClaim`，独立增加 `currentSessionStatus.url`。先认证 GET；只有直接响应 `claimable:true` 才向原 claim 接口 POST。其他状态、身份错误、过期、超时或未知立即停止领取与执行。
- claim 在持久交付事务内核对冻结信封及原权威状态。终态且尚未领取返回 HTTP 200、`claimGranted:false`，不返回交接文件或执行代码。GET 与 claim 之间发生终结也不能重新授权。
- 原诊断通过文件快照及同步最新缓存核对；状态查询不调用 `inspect/finalize` 或原生能力核验。业务状态通过冻结 callback 的精确 namespace 定位同一原请求，只读文件并同步复核当前缓存；不调用桥 restore/lookup 或 `service.open`。
- 普通原请求的已知持久终态优先于旧排队缓存。身份、来源、请求或检查点冲突不能授权。文件读取后的最终权威复核与领取决定之间没有异步间隙。
- 独立交付的唯一领取仍由原持久互斥控制；旧通知格式、原 callback 和冻结文件保持兼容。

## 限定 GET 契约

`GET /api/projects/:projectId/current-session/request-status?operationId=...&role=...&requestId=...`

认证：`Authorization: Bearer <原通知领取凭据>`。仅接受上述三个选择器；重复选择器、query 凭据及其他字段拒绝。凭据与原 session、project、operation、role 和 request 关系共同校验，通知令牌不能查询其他请求，也不成为编辑器凭据。

响应仅包含 `sessionId`、`requestId`、`claimed`、`claimable`、`status`。已过期返回最小 `expired/claimable:false`，不续租。错误身份沿既有 400/403/404/409 拒绝；响应不包含 callback、token、执行代码、交接文件、完整原请求、owner 或锁。

GET 前后隔离工程及私有会话文件逐文件 SHA-256 一致。冷读 editing/component 原终态时，`service.open` 调用数 0、工程内存目录数 0；原终态仍能准确返回。活跃但未加载工程的权限核对安全返回 unknown，不为查询打开工程。

## 既有协调恢复与制作接续

`component-generation-resume` 是已授权的零图片协调恢复/原返回保全交付。其 GET 本身只读；领取后的原受限 callback 仍可执行既有 inspect、保全同一次 accept-return、合法已保存候选审核等受约束操作。原 unknown/failed 不会因此变回 active，也没有新增 advance、图片许可或预算。

此类交付须同时匹配冻结 kind、originalRequestId、精确 component callback namespace、coordinationDelivery/coordinationDeliveries 的自身 delivery ID 和 checkpoint，以及完整冻结 coordinationContext。带 recoveryProbe 时还核对已加载原工程中的 operation、digest 和完整 challenge；cold 未加载时安全返回 unknown/false。

`component-generation-continue` 继续要求原活跃状态、服务端 `canContinue` 和相同持久交付/检查点；原终态或 unknown 不授予制作接续。

## 实际红绿证据

测试目录位于本独立工作树。Windows 测试进程设置 `TEMP/TMP` 为该工作树 `.scratch/terminal-wake-test-tmp`；普通 Node 的临时 loopback 服务通过可审批执行路径运行，不初始化 Codex 环境或沙箱账户。

1. 原诊断经公开 cancel 成为 cancelled，尚未领取；用实际队列通知的受限 Bearer 调用公开 claim。

   命令：`node --test --test-name-pattern="原诊断已结束且尚未领取" test/editor/current-session.test.js`

   修复前：1/1 失败，`原诊断已结束；迟到通知不得重新授予执行权`，实际 `true`、期望 `false`，235 ms。加入权威状态门禁后 1/1 通过，238 ms。

2. 活跃业务原 request 与制作接续 delivery 使用不同 ID。

   命令：`node --test --test-name-pattern="活跃原请求的明确制作接续" test/editor/current-session.test.js`

   首轮 1/1 失败，`claimable false !== true`；按原 callback namespace、originalRequestId 与持久 delivery 核对后 1/1 通过。原请求失败后同接续仍关闭。

3. 原 unknown/failed 上已持久授权的零图片协调恢复交付。

   两条实际公开 bridge → 持久 delivery → 限定 HTTP 状态/claim 用例先 2/2 失败，实际 `claimable:false`、期望 `true`；独立协调交付门禁后 2/2 通过。原业务继续关闭，原状态保持；伪造 kind、错误 delivery 和变更权威 checkpoint 均关闭。

## 最终回归

命令：

```text
node --test test/bridge/current-session-delivery.test.js test/local-callback-queue.test.js test/editor/current-session.test.js test/editor/host-diagnostics.test.js test/editor/routed-request-compatibility.test.js test/bridge-resume.test.js
```

结果：**100/100 通过**，14.98 秒。覆盖原诊断 verified、业务 completed/failed/unknown 的迟到通知只 GET；终态未 claimed；GET → 终结 → claim；发送前终结；状态纯读字节快照；错身份与过期；普通 active 唯一领取；跨实例及独立 Node 进程唯一领取；冷读原 editing/component 终态；持久终态与旧缓存；旧消息格式；私有消息与公开回执凭据遮蔽；既有恢复、原结果保持及原认证兼容。

命令：

```text
node --test --test-name-pattern="一次继续先向原聊天|原callback只接受原生|原请求未知即使" test/editor/task-continuation.test.js
```

结果：**3/3 通过**，3.19 秒。覆盖原未知请求零图片核对、同一原 owner 与原生恢复证明门禁，不增加图片许可。

## 验证边界

宿主已经接收排队的历史消息不能撤回；本修复不改写其原文件和摘要。历史格式仍可发起原 claim，但服务器权威门禁阻止终态重新授权。新通知先 GET 停止。上述“只 GET”是受控协议客户端与消息指令验证，真实宿主排队处理由正式验收另行记录。

领取互斥的跨实例、重开及独立 Node 进程证据不等于多个产品进程同时改写业务终态的实时事务保证。软件测试不外推真实 alpha 合格、素材补缺、装配、保存导出或任务 06/07 的完成状态。
