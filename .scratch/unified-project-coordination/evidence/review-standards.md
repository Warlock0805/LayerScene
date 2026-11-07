# Standards 审查

范围：`git diff f94054323d6f7f462a942920f50f12ee4fe85a72...HEAD`；最终 HEAD 为 `efb46c086121d567cfbe7f05afdd179d54454590`。已读取完整提交清单，并复核 `3b67bec..efb46c0` 的长事务、原候选审核与原锁恢复增量。

## 硬规范发现

**[P2] 历史副本被重复计入真实宿主容量** — `src/editor/host-image-capacity.js:34-36`，同类图片计数见第 32 行。

新增分支直接按 `task.inFlight` 向 `occupied` 追加记录，没有排除 `portableRecovery.taskIds/requestIds`；导入保留原任务的在途状态，只将其标为历史。因此原工程一个在途任务与它的只读导入副本，会被算作两个真实执行位置，阻止其他工程的合法设计或制作；原工程结束后副本的历史状态仍可长期占位。

规范来源：`docs/agents/domain.md` 要求“遵循当前适用的 ADR”；`docs/adr/0008-current-chat-coordination.md:11` 要求“所有路径的跨工程、历史来源和独立副本保护继续生效”，第 23 行要求“历史请求保留原聊天和原认证”。历史副本记录不能成为新的实际执行占用。

最小只读复现：以纯内存服务提供原工程 `inFlight:true` 的 `old-task`，再提供含相同任务且 `portableRecovery.taskIds:['old-task']` 的副本，直接调用 `hostImageCapacity`，实际得到两份 `old-task` 占用与 `available:0`；真实在途任务只有一份。应按原执行归属过滤历史条目，并覆盖图片、组件调用及视觉稿占用。

## 启发判断

未发现需要单列的可操作 smell；不以命名或个人抽象偏好要求重构。

本轴共 1 项，最高 P2。上述复现未修改产品、服务、真实工程或素材。
