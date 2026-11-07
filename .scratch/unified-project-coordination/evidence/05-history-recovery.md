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
