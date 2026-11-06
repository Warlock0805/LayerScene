# 整批组件预算实施证据

核对日期：2026-11-06。

## 预算与确认

- 制作范围按实际新增成员推荐总额：透明组件每件推荐 2 次，单图每件推荐 1 次；用户可修改总额，再展开修改逐件分配。
- 服务核对实际范围与制作路线：新增成员至少 1 次，透明组件最多 6 次，单图最多 4 次。只输入总额时先给各件首轮额度，再逐轮分配剩余额度；显式逐件分配须完整覆盖新增成员且合计等于总额。无法满足时明确显示允许区间或分配错误。
- 总览列出实际成员、具体版本复用、已完成、原批准及新增，分别展示新增合计和原范围分配，并记录逐件路线、上限与停止条件。
- 一次确认冻结实际逐件分配。确认前修改设置须重新生成总览；清单、来源、复用或页面变化按原范围保护逐项核对。重复确认与重开继续引用原批准、请求及装配；零新增范围沿原停止条件引用已有装配。
- 制作继续使用原逐件批准与图片账本。未知结果、预留和已分配额度保持原记录，各件不会自动借用其他成员额度。单件失败及待核对状态沿原请求显示，独立成员可继续。
- 编辑器在后台刷新时保留逐件输入与焦点；尚未更新的分配及设置需要重新核对后才能确认。

## 公开接口

- `POST batch-components/settings` 支持 `settings.totalMaxCalls` 与可选 `settings.allocations: [{itemId, componentId, maxCalls}]`；图项身份区分不同界面中的同名组件。
- `review` 返回 `recommendedMaxCalls`、`minimumMaxCalls`、`maximumMaxCalls`、`totalMaxCalls`、`originalAllocatedMaxCalls` 和 `settingsDigest`。
- 每图制作输入继续使用 `maxCalls`、`memberBudgets`、原批准与 `assemblyBatchId`。`productionMembers.kind` 区分 `new`、`existing`、`completed`、`reuse`，原请求、剩余次数与实际版本继续保留。

## 自动化验证

在独立临时工程与动态测试端口运行，外部宿主和图片返回使用受控边界：

- `node --test --test-force-exit test/editor/batch-component-production.test.js`：37 项通过。覆盖总额推荐及上下界、路线逐件上限、同名组件归属、合法分配、确认冻结、未知及重开、零新增、设置变化、界面反馈与输入保留，以及原批量分析、制作、复用和装配回归。
- `node --test --test-force-exit test/editor/continuous-creation.test.js test/editor/continuous-reuse.test.js test/editor/component-production-workflow.test.js`：30 项通过。覆盖原批准逐件额度、账本审核及耗尽、合法修正、独立失败、具体版本复用、普通文字与自动装配。该组在整批预算接入版本运行，涉及的逐件制作模块保持原实现。

## 实际验收范围

当前证据证明受控 HTTP、编辑器交互、预算与恢复契约。统一产品服务中的真实宿主派发、实际图片质量及完整用户任务由主代理验收；本任务未启动产品服务或进行图片调用。任务继续保持待实际验收状态。
