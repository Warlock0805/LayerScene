# 05：离开视图继续与中断后恢复

Status: ready-for-agent

**Resolution:** completed

规格：[工程主聊天与分层执行规格](../spec.md)。统一实施规则与任务关系见[实施索引](../ticket-plan.md)。

**What to build:** 让已批准工作在关闭聊天视图或切换聊天后继续；退出 Codex 或连接中断后，保留进度和在途记录。重开时用户点一次“继续”，系统先核对原执行者、原调用和待保存返回，再恢复合法剩余工作，明确暂停的任务保持暂停。

**Blocked by:** [02：编辑器首次准备与主聊天自动唤起](02-project-coordinator-routing.md)、[03：单图组件制作与合格素材回流](03-image-coordination.md)

**验收覆盖：** A08、A10

## 验收

- [x] 真实关闭聊天视图或切换聊天后，已批准任务继续推进并按原请求回流；视图关闭、宿主退出、归档和明确暂停具有各自真实语义。
- [x] 退出宿主或断连后，原请求、attempt、执行者、批准、剩余额度、锁和待保存返回保持可追溯；重开准确展示中断或未知状态，不自行恢复已暂停范围。
- [x] 用户一次“继续”先核对旧执行者与原调用；能继续的沿原契约恢复，无法确定的保持具体阻塞与原因，未知调用不重新派发。
- [x] 旧 owner 尚未结束且未满足合法恢复条件时不能接管写入；每个图级账本保持唯一写入者，待保存的原返回优先完成保全。
- [x] 重复点击继续、刷新、直接领取与队列竞争不会重复执行或消耗预算；迟到返回仍归原任务和原版本。
- [x] 恢复保留有效批准和冻结工作流版本，明确暂停继续保持；更换入口或会话续期不自动创建新契约或新额度。
- [x] 实际浏览器显示准确的等待、恢复、失败和可继续范围，用户可返回原画布并保留草稿及人工编辑。
- [x] 受控故障测试与真实宿主关闭视图、退出重开证据分别记录；原奖励样本持续独立暂停，恢复验证使用隔离专项工程。

## Comments

故障注入与真实重开证据分别记录。

2026-11-07：用户实际打开“历史副本主聊天接入验收”并切回实施聊天，确认观察时间06:19:01Z。前一设计回合06:18:45Z结束，与操作窗口接近，不用于证明跨越切换时刻的在途继续。保持验收聊天视图关闭后，浏览器提交零图片文字原请求 `3c719a73-a4b0-4086-a9fd-080c7b4d65d6`，共同准备复用同一主聊天editing职责；原队列自动运行回合 `01a1b4ac-aa81-7fd0-8d91-cbbb171f919a`（06:22:57Z–06:24:08Z），原认证 completed/candidate，未手动业务“继续”、图片0。见 `05-native-view-switch.json`、`05-background-native-turns.json`、`05-background-zero-result.json`。该证据证明切回后后台执行，真实宿主退出重开及原owner一次继续仍单独待验。

2026-11-07：已实现任务中心一次继续、持久恢复核对与原 callback 原生执行者核验。公开 API/UI、并发点击、冷服务重开、暂停、原返回补存、旧范围冻结、未知请求与旧入口共用门禁通过受控零图片回归。原生适配采用授权 root 线程实际观察到的 `namespace:collaboration/name:list_agents` 调用与完整返回结构；只按精确 canonical owner、原请求/runId 与本次挑战核对。证据和真实验收步骤见 [05 恢复证据](../evidence/05-history-recovery.md)。真实关闭聊天视图、真实宿主退出重开、原 owner 接续与实际浏览器验收保持开放；未填写 Resolution。

2026-11-07：根据正式工程已审核失败并达到原批准上限的 C01 浏览器反馈，任务中心改为按同一 attempt 的最后有效审核展示质量失败、停止上限与原审核原因，保留历史候选、原 PNG 和手动查看入口。公开完整事务及 API/UI/原文件/返回画布回归已通过；更新后的正式浏览器复核仍由 root 验收，任务保持开放。

2026-11-07：长图级事务改为在已认证 execution-start 成功后解除初始响应等待，初始超时与实际执行未知分别记录。一次继续对已保全的当前原候选单独授权审核，普通进度不解除未知；有效原审核解除对应未知后，后续阶段仍通过原 advance 与原批准。已核验 completed 的同一原 owner 可沿直接授权使用既有官方恢复处理同身份过期锁，迟到授权保持明确暂停。同步集成 3b67bec 后，恢复整组 34/34、公开事务与界面交叠 8/8、既有阶段接续定向 6/6 通过。红绿、命令与输出见 [05 恢复证据](../evidence/05-history-recovery.md#长图级事务与原候选恢复)。冻结内置规则字节及正式图片保持；真实宿主退出重开和一次继续继续由 root 取证，Resolution 保持开放。

### 2026-11-07 真实宿主重开与原执行者完成验收

本次基于已整合软件与原专项工程逐项核对，八项正式条件满足。用户实际退出并重开同一Codex主聊天；新工具连接、原进程退出、原binding/session续期及原请求、attempt、owner/run、批准、原PNG/完整返回和人工画布保全分别取证，见[重开保全](../evidence/05-real-host-reopen-preservation.json)。观察器先到期、`offlineObserved:false`，不将其写成离线窗口观察；02的真实离线提示继续独立验收。

用户同一次“继续”沿原operation核对。原生registry缺项、工具包装差异、挑战续窗及原生v2通道分别安全处理；直接callback只发放一次恢复许可。通用send明确拒绝后核对原child与canonical，沿原协作通道恢复同一`/root/runtime_amber_image`、同一native child，未创建替代owner。原owner官方resume返回HTTP200、generation2，仅审核已保存原候选，不授新图片调用；实际深浅底审核通过，原commit-reviewed解除对应unknown，原completed回写成功并释放图级owner。见[一次授权](../evidence/05-real-owner-native-issued.json)、[实际拒绝](../evidence/05-real-owner-send-rejected.json)、[官方恢复公开摘要](../evidence/amber-runtime/10-resume-response-public.json)、[审核提交公开摘要](../evidence/amber-runtime/12-commit-reviewed-response-public.json)、[原完成公开摘要](../evidence/amber-runtime/13-completed-response-public.json)、[中间回执](../evidence/amber-runtime/14-recovery-receipt.json)、[授权范围核对](../evidence/amber-runtime/15-completion-authorization-check.json)、[最终图级收尾](../evidence/amber-runtime/16-image-closeout.json)及[原child最终completed](../evidence/05-original-owner-native-final.json)。14为中间暂停记录，最终完成以13/16及原生最终回合为准。

恢复新增图片调用0，原direct一次合格即停，unused3保留且不移用；原PNG1295×1214字节、完整返回摘要、原attempt和冻结版本保持。实际浏览器已核对成果已保存、图片合格1/1且装配1/1、文字2/2、整屏待审核；旧恢复提示置于可展开历史，默认终态无继续按钮，返回原画布并保存有效，见[终态](../evidence/05-browser-resumed-final-task-center.ax.txt)、[历史](../evidence/05-browser-resumed-final-history.ax.txt)、[返回画布](../evidence/05-browser-resumed-final-canvas.jpg)。明确暂停、原锁身份、重复点击/冷重开唯一授权与未知不重发由[原公开恢复证据](../evidence/05-history-recovery.md)、[原生兼容](../evidence/05-reopened-owner-compatibility.md)、[安全续窗](../evidence/05-reverification-window.md)和[终态展示](../evidence/05-completed-task-history.md)的受控回归验证，不冒称真实故障均发生。奖励原SHA保持；任务关闭不代表整屏定稿或02离线/07alpha通过。

### 2026-11-09 迟到唤醒与独立恢复交付

[迟到唤醒软件证据](../evidence/02-terminal-wake-fix.md)补齐普通终态或unknown请求的通知抑制、限定纯GET及持久领取重核。已授权零图片协调恢复/原返回保全按本次delivery、检查点、完整上下文及当前身份独立核对，保留原unknown/failed上的合法核对、同次原返回保全和已保存候选审核；原业务不改回active，不授新图片、advance或预算。制作继续仍需原合法canContinue，recoveryProbe冷态无法不open核对挑战时拒绝新领取并保留原记录。

软件六组100/100、原owner恢复3/3通过；受控故障、只GET协议客户端与历史真实重开证据分别适用。原八项验收及历史关闭记录保留，新增正式证据见[矩阵E22](../evidence/06-acceptance-matrix.md#新增真实证据)。宿主已接受的旧通知正文、文件和摘要保留，不以新协议改写历史消息。

[正式零图片验收](../evidence/02-terminal-wake-real-validation.md)记录活跃主聊天r2限定GET→单次领取→原生verified→GET停止，增量1份文件及原固定代码摘要核验通过；不是新增宿主重开证据。真实Chrome保存与新环境重开均complete，原关闭按钮和独立文字保留。[最终保护](../evidence/02-terminal-wake-final-preservation.json)确认原三代任务/图片、31材料、完整工程revision98、奖励及两处已有修改保持；本次图片0，原透明续作2/2及谱系6/6停止不变。
