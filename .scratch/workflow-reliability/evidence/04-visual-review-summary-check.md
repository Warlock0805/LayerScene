# 视觉保留复核与任务摘要

日期：2026-11-06。任务：04。集成基线：`cfc897e`。视觉审核依赖：任务 05 的 `4c870ef`、`6c28026`。固定应用与测试版本：`616a65b6be404ecf7cd70aebb2e4c6e962f59427`。

## 状态投影

任务摘要读取原候选的 `reviewRequired` 和 `preservationReview`。审核仅在其 `inputDigest` 匹配原候选、`candidateSha256` 匹配实际 `effective.sha256` 或原始 PNG 摘要时作为当前审核依据。

- 当前审核为 `failed` 时使用既有 `revision_required` 状态，显示“原视觉稿保留要求未通过，待修订”。
- 当前审核为 `uncertain`，或新候选尚缺适用审核时使用既有 `awaiting_review` 状态，显示“原视觉稿保留要求待实际审核”。
- 适用审核通过且原候选已采用时，才沿既有完成条件显示 `completed`。

失败和待核对结果均通过既有 `view_candidate` 动作定位同一原视觉候选。本次没有修改任务 05 的正式采用门禁；选择记录、PNG、批准及原图片账本仍由原实现维护。

## 公开红绿验证

新增用例通过公开 API 完成原请求、保存独立逐项审核、采用候选，再把同一候选的蒙层保留结论分别保存为 `failed`、`uncertain`。红灯观察为审核失败后仍返回 `completed`；实施后两种结果分别返回 `revision_required`、`awaiting_review`。

实际编辑器模块在受控 DOM 中打开任务中心后显示对应待处理文案，下一步仍能进入同一原候选。每次复核后独立核对：

- 原请求和候选身份保持一致。
- `selection`、`pageSelections` 与原预算逐项不变。
- 原 PNG 字节保持一致。
- 宿主派发数量保持 1，没有额外派发。

原重启恢复用例同步核对新候选“待实际审核”的语义，审核后仍能采用原候选并完成。

## 必要回归

固定版本检查为 **67/67 通过**，失败、跳过、取消均为 0，退出码 0，耗时 21931.3985 ms。日志见 [04-visual-review-summary-regression.log](04-visual-review-summary-regression.log)。

```text
node --test test/editor/task-recovery.test.js test/editor/visual-drafts.test.js test/editor/portable-project.test.js
```

服务器使用临时端口，工程和 TEMP/TMP 均在任务独立工作区，图片为已知 PNG，宿主为边界替身。真实产品入口及真实视觉质量由主代理按实际证据验收；本票保持开放。
