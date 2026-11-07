# 真实宿主重开验收

工程与服务：`E:/LayerScene`，`http://127.0.0.1:4325/`。产品服务由 root 维护，普通 Node 更新与 Codex 宿主退出分别取证。所有原始素材、未审核候选、回执和旧工作树保持。

## 退出前检查点

2026-11-07T08:09:39Z：集成分支 `codex/unified-project-coordination`，产品源码 `13cf8b69d95da74fb198798859e04c0c0cdf1e25`、PID `40112`。实际浏览器停留原专项工程 amber 任务中心，尚未点击本次“继续”；见 `evidence/05-browser-before-host-reopen.ax.txt`、`.jpg`。服务更新前已核对全部打开工程保存一致，原奖励工程未打开。

唯一 fresh 修复者已交付全部审查与展示修复，原两轴最终复核通过；09正式七项验收随 `b3587bd` 闭合。01/03/04/09/10已完成，02/05/06/07/08保持开放。原候选、原批准及实际消耗仍为下述状态；宿主与alpha的未验条件保持，不将软件回归或产品Node重启代替真实宿主重开。

原 root 线程、默认 `C:/Users/Administrator/.codex` 与 `windows.sandbox="elevated"` 已核对，未启动独立Codex环境。原工具pipe只保存摘要 `366fa415724994371810545dd8bec26c8f172fc3e230285d4e184142ea1590f7`，见 `evidence/05-host-preflight.json`。重开后比较实际新摘要，不能把旧产品进程仍运行视为新宿主接线已恢复。

最终宿主前文档已合入 `889d5e852fa948ef036eae967a623ecde809e932`，产品代码仍为上述 `13cf8b6`。第六次原生挑战续期08:11:25Z完成，原editing的binding/session不变，新到期时间为08:41:07Z；公开证据 `evidence/02-editing-renew6-begin.json`、`02-editing-renew6-complete.json`。重开后若连接代次变化或续期到期，沿同一操作用新序号再次续期，不创建替代请求。

只读观察器08:13:04Z启动，PID `31896`，任务记录 `evidence/05-host-observer-job.json`，实时追加日志 `evidence/05-host-observer-8716df97cdd94a25b587f37de791e192.jsonl`。最长到08:23:04Z。重开后先读取该日志及对应stderr；日志只读追加，等待结束后再提交。若观察器到期但已记录真实 `unreachable`，保留实际离线片段，再另外记录重开后的真实可达状态，不把未观察到的变化补写成观察器事件。

## 原候选与归属

- 工程 `dc7daf79-1057-486a-8633-ed49b722933c`，amber 页 `cd233285-7435-4581-b73d-64d79486a7b9`。
- 原主聊天 `01a1b40e-a7d4-7b20-9b74-a8a631366c26`；editing 操作 `upc-real-editing-01`，binding `35aca6ba-05c0-4340-90cb-4fd162538693`，session `abb32cfe-d18b-4871-a405-86e3636f3936`。明文会话凭据只在应用私有 `.upc-acceptance/editing-session.json`。
- 原请求 `6a29e251-1989-43e4-8290-dcb8353a7bc3`，任务 `325c57d5-f028-4f16-82b6-fcaf111e808a`，图片任务 `727bcfae-d503-45dd-8bd3-5965a1d11a9a`。
- 原 owner `/root/runtime_amber_image`，原 runId `64fdf845-a5ec-44a1-8b28-759dd261de37`，原生线程 `01a1b4c6-01e4-7c83-a7d7-7509b377bc4f`。
- direct attempt `e58ae37ccde24cda94bd840a78119e7d` 已完整保全并 accept-return，`saved_pending_review`、`inFlight:false`、审核 pending。原完整 JSON SHA `e0d9cba61771398a90c1d2a2751f7ba8285d821b24025e60af86a64cd6a45c26`；原 PNG SHA `d491d95c5db32b14fb41ee77599871028a1b744929fe3914bbcb66cb1feb2738`。
- 原锁租期到 `2026-11-07T07:29:31Z`；到期后依赖原 owner 官方恢复及真实锁核对，不用只读查询续租。
- 原限定信封 `C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/amber-image-envelope.json`；凭据不复制到公开证据。

## 退出前

1. 容量/替换/原候选恢复的两轴审查问题由唯一 fresh 实施者 `review_fixes` 统一 TDD 修复，merger 整合，相关复验及审查复核通过。
2. 保存所有打开工程，核对内存与磁盘一致，在原地址更新普通 Node 服务；浏览器刷新。
3. editing 原操作用 `renew-begin`、本 root 默认 `open_in_codex` 精确挑战、`renew-complete` 续期，保留原 binding/session/批准。
4. 将当前分支、服务 PID/HEAD、原候选摘要和所有新证据提交。确认各实施者已交付并结束，实际图片没有在途工具调用。
5. root 启动 `observe-host-reopen.mjs`，使用本轮唯一新日志名并隐藏窗口。观察器仅核对宿主可达性变化与原候选、每 5 秒检查、只记状态变化、最长 10 分钟；不派发业务、不恢复账本、不调用图片、不启动独立 Codex 环境。
6. 请用户完整退出 Codex、等待至少 10 秒，再重开同一本聊天并回复。真实离线必须有观察器的 `unreachable` 与原请求保留证据；只关闭视图不算宿主退出。

## 重开后

1. 核对实际 workspace/branch/服务/进程、当前 root 的 `CODEX_THREAD_ID` 与新工具 pipe 摘要。保持同一 `CODEX_HOME` 与 Windows 沙箱配置，不能初始化其他账户。
2. 若普通产品 Node 仍继承已关闭 pipe，先保存全部已打开工程并核对后，在同一 4325 用新的实际 root 环境更新普通 Node。记录此项是接线更新，不以它代替宿主退出。
3. 沿原 `upc-real-editing-01` 新挑战续期；浏览器刷新，打开原工程 amber 任务中心，只点击一次“继续（先核对原执行）”。
4. 读取原请求的恢复挑战；root 直接实际 `collaboration.list_agents`（可用精确 path_prefix），保留同一次完整返回。沿原限定 callback 回写 `execution-reconcile`，字段为原 task/owner/image/run、挑战 operationId/digest、工具名与同一次完整原工具对象。不得自报执行者仍在。
5. 仅直接 `application.ownerContinuation` 授权才一次 `followup_task` 该精确原 owner。若 `requiresResume`，原样交接 `resumeArguments`，由原 owner 沿原 callback 调用官方 resume，再核对真实锁；root 不写图级账本。
6. 原 owner 实际对原候选完成一次审核。合格立即交付并停；真实失败才走原批准 solid1、合格中间图后 alpha2，每次 alpha 全新隔离且原唯一许可。专项已实际使用 4/7，剩余 3 次仅属于 amber 的这些合法阶段；未知与保存失败不重生。
7. 实际原 owner 缺失、无法 followup、原返回/锁不适用时保留具体阻塞及素材，不创建替代 owner 或新调用凑验收。记录受影响项并继续可独立的软件/文档工作。

## 关联证据

`evidence/amber-runtime/09-saved-pending-review-summary.json`、`native-tool-timing.json`、`05-history-recovery.md`、`review-standards.md`、`review-spec.md`。原奖励工程 SHA 保持接手值 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c`，不打开或恢复。
