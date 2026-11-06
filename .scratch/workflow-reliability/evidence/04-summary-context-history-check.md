# 界面上下文与历史任务额度核验

日期：2026-11-06。任务：04。集成基线：`306ae11`。固定应用与测试版本：`55e3919487a3a0df5f3eb0b2afba7cc67e309a13`。

## 界面行为

任务中心通过 `getPage: currentPage` 读取当前画布。当前页摘要位于 `task-recovery-current-summaries`；本页没有任务时显示当前页名称及“本页暂无任务”。其他界面的摘要和原请求分别放在折叠分区中，卡片标为“其他界面”，原任务入口仍能切换到对应界面并返回画布。

下一安全动作的显示覆盖原候选、已保存成果、原返回归属、历史记录及现有恢复动作。未知动作使用自然语言核对提示，不向用户显示内部枚举。

正式备份恢复后，任务和摘要投影 `historical: true`、`budgetTransferable: false`。历史已用、预留、待核对、原余额及批准上限仍保留原账本数值；界面将其标为原工程历史账本，并明确不能在本副本续用。下一步只查看历史成果与原工程依据。`recovery.canContinue` 为 false，原续作 API 仍由既有历史任务门禁拒绝。正常工程的 `budgetTransferable: true` 仅表示归属当前原工程，不构成新的图片调用许可；实际继续条件仍采用原权威记录及 `actions` 门禁。

暂停批次的 `deferredApplication` 结果通过原 `deliveredVersionId` 查找素材，并继续核对版本摘要及 `generation` 的任务、请求、批准、组件和契约归属。合格保存的原版本投影为 `saved_pending_placement`，显示“合格素材已保存，恢复本批后装配”；页级动作继续采用原 `assembly.closeout`。这一投影不改变装配完成状态。

## 公开行为证据

每个切片均通过已确认边界先取得有效红灯，再实施并通过：

| 行为 | 红灯观察 | 绿灯观察 |
| --- | --- | --- |
| 当前页上下文 | 缺少当前页分区，其他页被标为当前页 | 空白页显示本页无任务；展开其他界面后可进入原任务并返回，重新打开时按已切换的真实当前页显示。 |
| 动作文案 | 直接显示 `view_candidate` | 原候选与采用后成果分别显示可理解的下一步，图片派发次数保持 1。 |
| 副本历史额度 | 缺少历史归属标记；下一步仍是普通原请求核对 | 正式 `backup` → `project-import` 后账本数值逐项一致，显示历史余额，副本不出现可用剩余额度或续作按钮；续作 API 返回 409，原工程保持不变。 |
| 暂停原合格素材 | 已审核保存的素材仍显示 `awaiting_review` | 真实随附账本完成预留、原返回保存和审核后，暂停交付显示已保存待装配；恢复只应用同一版本，版本总数为 1，没有新增组件制作派发。 |

固定版本的有限相关回归为 **77/77 通过**，失败、跳过、取消均为 0，退出码 0，耗时 96298.4668 ms。完整日志见 [04-context-history-regression.log](04-context-history-regression.log)。

```text
node --test test/editor/task-recovery.test.js test/editor/generation-recovery-http.test.js test/editor/portable-project.test.js test/editor/workflow-workspace.test.js
```

所有服务使用独立临时端口，工程和 TEMP/TMP 位于任务独立工作区；界面检查执行实际编辑器模块，使用受控 DOM，图片为已知 PNG，宿主为边界替身。本子任务未操作持续工程或统一产品服务。

## 验收边界

本轮证明代码、公开 HTTP 与实际界面模块的上述行为。统一产品入口的实际点验由主代理记录；真实宿主审批认可仍按其实际证据判断。任务保持开放，未填写 `Resolution: completed`。
