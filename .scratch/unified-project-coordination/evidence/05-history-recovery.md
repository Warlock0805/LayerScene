# 离开视图与原执行恢复证据

## 软件行为

公开入口：任务中心“继续（先核对原执行）”，`POST /api/projects/:projectId/continue-task`。状态查询沿原 `task-recovery`，原执行者核对沿原限定 callback 的 `execution-reconcile`。

- 同一原请求的继续在并发点击、刷新和服务冷重开后保持同一恢复操作，不创建图片 owner、attempt、批准或预算。
- 恢复优先补存同一待保存返回；原暂停、原工作流、原批准、原预算与人工文字保持。工作流指纹不符持久显示具体阻塞。
- 真实原生证据门禁与旧恢复入口共用。原 owner 仍运行时等待；原回合结束且原账本核对合法时，只在本次直接回执发放一次向同一 owner 的接续指令。未知原请求保留阻塞与余额，不能借余额重新派发。
- 冻结范围、owner/runId 或连接代次变化使旧回执失效；主聊天不代写图级账本，原锁不转移。
- 任务中心可返回画布，原图级 owner 与已有人工文字不改变。队列消息只要求零图片原生核对，不混入首次创建 owner 的执行指令。
- 画布撤销与重做保留恢复操作及已发放的接续记录，不因编辑历史恢复旧快照而再次发放。
- 原私有认证缺失时保持具体阻塞，继续核对不自动创建新 callback 凭据。

红绿路径分别覆盖：入口缺失、原 callback 未支持核对、任务中心按钮缺失、接续回执重复发放、冻结范围变化、暂停阻挡同次返回保全、不支持宿主误显示排队、工作流受阻误留提交中；随后针对各项通过对应公开行为测试。

测试文件：`test/editor/task-continuation.test.js`、`test/editor/task-recovery-native.test.js`、`test/task-recovery-queue.test.js`。受控委派与原生边界夹具不启动真实模型；图片生成调用为 0。服务冷重开不是退出真实 Codex 宿主。

2026-11-07 验证结果：恢复相关必要回归 116/116 通过，最终恢复专项与画布历史回归 18/18 通过。前者覆盖消息桥原认证、旧协调与制作接续、原生身份、原返回保全、原预算、任务中心和冷服务重开；后者包含最终的冻结工作流受阻、原请求冻结索引一致性、原认证缺失及撤销重做接续记录保护。执行均使用独立临时工程和随机本机端口。

同步集成 `13b2d45` 的隔离 alpha 与阶段上限后，恢复专项及画布历史 18/18 复验通过；原未知执行、权威契约视觉规格与预留事务回执缺失三项交叠回归 3/3 通过。`git diff --check` 通过，工作区保持干净。共享容量的其他批次回归由对应任务分别记录。

## 原生日志兼容性

仅按授权的 root 线程 `01a1b40e-a7d4-7b20-9b74-a8a631366c26` 从本机只读索引查询精确 rollout，核对该线程已存在的 `list_agents` 调用与返回结构。未读取其他会话。

已观察结构：

```json
{"type":"response_item","payload":{"type":"function_call","status":"completed","namespace":"collaboration","name":"list_agents","arguments":"{}","call_id":"原调用标识","internal_chat_message_metadata_passthrough":{"turn_id":"原回合标识"}}}
{"type":"response_item","payload":{"type":"function_call_output","call_id":"同一原调用标识","output":"完整工具返回的JSON字符串","internal_chat_message_metadata_passthrough":{"turn_id":"同一原回合标识"}}}
```

`agents` 中使用精确 `agent_name` 和 `agent_status`，没有要求不存在的 `agent_id`、`thread_id`。完成回合按外层 `{completed:字符串}` 识别；字符串内容不作为调用、保存、锁或业务完成证明。本机适配器核对本次挑战时间窗、原聊天项目归属、同一调用与回合、完整返回及精确 owner，并保存原生调用索引和完整返回摘要。

## 真实验收入口与条件

由 root 在 `http://127.0.0.1:4325/` 的隔离专项工程实施：

1. 保存工程，确认原请求、冻结工作流、原批准、原图级 owner/runId、attempt 与预算。
2. 关闭或切换聊天视图，取得原执行者继续推进、原请求回流及实际浏览器证据。
3. 真实退出宿主或断连后重开，确认中断与未知状态准确，点击一次继续。主聊天执行真实 `collaboration.list_agents`，以信封规定的 `execution-reconcile` 沿原 callback 回写。
4. 服务核验后，原 owner 运行则等待；只有本次直接返回 `application.ownerContinuation` 时，主聊天实际 `collaboration.followup_task` 同一 owner。已释放 owner、未知调用和原锁失效均保留阻塞。
5. 核对迟到原返回、暂停范围、原预算、唯一写入者、草稿与人工编辑，并取得真实浏览器返回画布证据。

真实关闭视图、真实退出重开与真实 owner 接续尚待 root 验收；本文件不将软件回归或原生日志结构核对等同于这些验收。原奖励工程与已用两次图片样本保持独立，本任务未启动产品服务、浏览器、独立 Codex 环境或真实图片执行者。

## 已审核候选与批准上限

任务中心依据当前 attempt 最后有效的保存或审核事件展示状态。已执行 `reject-reviewed` 的候选在原事务达到 `budget_exhausted`、原 callback 失败并释放图片 owner 后仍显示质量未通过，保留原审核原因、原 PNG 和缺件记录；额度已用完时下一步为 `stop_at_approved_limit`。手动查看原审核和历史候选的入口继续可达。

受控公开事务回归覆盖 C01 质量失败到一次批准上限、C02 原图合格交付、图级回执缺件及 owner 释放。API、任务中心摘要与原记录文案、原 PNG 字节、手动查看及返回画布链路 1/1 通过。历史拒绝、未知原请求及冻结恢复索引三项定向回归 3/3 通过。该验证使用临时工程与夹具 PNG，不进行图片生成或真实图片重审；正式工程的更新后浏览器状态由 root 单独复核。

状态修复后的任务中心与一次继续整组回归 32/32 通过，保持历史成果、待审核新候选、停止保护、原余额及恢复认证语义。

同步集成 `86d0c7d` 后，完整保留独立副本的历史状态包装；质量失败到上限、独立副本任务恢复及原完成记录三项定向回归 3/3 通过。同 attempt 的审核推断限定于已到上限或确定缺件的停止终态，仍在执行的任务继续沿原状态处理。

## 长图级事务与原候选恢复

初始响应等待在原限定 callback 的 `execution-start` 经服务端原领取、执行身份和图级 owner 检查成功后解除。排队、仅领取和错误 owner 的自报开始不解除等待；初始超时记录 `response-timeout`，实际执行未知记录 `execution-unknown`。已登记开始不证明模型持续在线，也不刷新 skill 租期。

一次继续仍先核对真实原 owner 的 completed 状态。当前 attempt 的原 PNG、完整返回、原阶段保存状态与摘要全部核验成功且没有在途调用时，可以发放唯一的 `scope:"candidate-review"` 原 owner 接续。已解决的保存阻塞只表明原返回已保全，不授予新图片调用。原请求仍未知时，inspect 和重复 execution-start 均保留未知；只有同 attempt、同候选摘要的有效审核回执才解除对应未知。审核失败后的合法下一阶段继续通过原 advance 直接许可、原批准、原阶段上限和 alpha 隔离，不重发旧 attempt。旧审核回执重放不能解除后续 attempt 的未知。

同身份过期锁的恢复由原 owner 沿原 callback 提交直接接续回执中的 `resumeArguments`，服务再次核对本次 recovery_operation_id、原候选、检查点及暂停，再调用既有官方 resume。只读核对保持原锁字节；官方恢复成功后重新核对实际锁状态，保留原 owner/runId 和原 PNG。明确暂停、锁缺失、损坏或身份冲突保持安全阻塞。方向替换继续冻结新生成与重试；已发出且完整保存的原候选可经受限恢复完成审核与旧版本归档。冻结工作流 `black-white-pair-ui-assets-2026-10-27` 未修改任何字节。

TDD 红测先确认：已认证开始仍被初始 timer 改为 unknown；resolved 保存阻塞错误阻止候选审核；已知候选的原请求未知时无法恢复审核；原候选已审核后仍被永久限制下一阶段；仅自报 executor_ended 即可续租；迟到恢复授权清除了明确暂停；官方恢复后的旧过期诊断继续阻止合法派发。对应绿测均经过公开 HTTP 与临时工程冷重开，不调用图片工具。

同步集成 `3b67bec` 后，必要验证为：

- 恢复整组 34/34：[完整输出](05-lifecycle-final-tests.txt)，覆盖原认证、唯一继续、冷重开、原生核对、初始等待、原候选审核与合法下一阶段、过期锁及旧回执保护。
- 原单图 owner、保存阻塞、质量失败上限、方向替换后的原返回与隔离 alpha、任务中心未知及冷重开 8/8：[完整输出](05-lifecycle-compat-tests.txt)。
- 既有 generation 定向 6/6：原预留回执丢失、末次原返回零余额审核、原阶段候选恢复、明确暂停、无 owner 的原余额队列接续、已审核 solid 续 alpha。命令为 `node --test --test-force-exit --test-name-pattern='原solid交付后的再次中断|面板按原余额接续|最后一次原返回已保存|原阶段已保存而历史|暂停只停止新增调用|原预留已发生但外层回执丢失' test/editor/component-generation.test.js`。

本轮图片调用为 0，未操作正式工程、产品服务、浏览器或原图片执行者。受控 Node 服务冷重开属于软件验证；真实宿主退出重开、原桌面管道更新、原会话续期、原 owner 可见性与真实 followup 接续仍由 root 单独取证，任务保持开放。

## 真实宿主重开与原owner完成

[重开保全](05-real-host-reopen-preservation.json)记录用户实际重开、新旧工具连接、原进程退出及原请求/attempt/owner/run/批准/原返回与画布保全。观察器先到期、offlineObserved=false，不据此证明离线提示。沿同一次继续发放一次授权后，通用send明确拒绝，主协调者核对同一原child和canonical再由原协作通道接续；原owner官方resume恢复原锁generation2、真实原PNG审核、commit及原completed回写完成、owner释放。原child最后回合completed，恢复新增图片调用0。见[原生最终状态](05-original-owner-native-final.json)、[图级最终回执](amber-runtime/16-image-closeout.json)及[父级最终核对](08-original-batch-final.json)。

完成回写曾因审批范围理解而暂停，授权来源和冻结payload逐项核对后才提交；中间记录[14](amber-runtime/14-recovery-receipt.json)与[15](amber-runtime/15-completion-authorization-check.json)保留，最终完成依据[13](amber-runtime/13-completed-response-public.json)与16。受控暂停、未知、锁身份、唯一授权和冷重开证据继续适用，不把所有故障都记为真实发生。实际浏览器终态显示成果已保存，历史核对可展开而不覆盖当前结果，返回画布并保存有效；任务05八项正式条件满足，02离线提示与07真实alpha独立开放。
