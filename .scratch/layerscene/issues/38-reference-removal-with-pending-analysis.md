# 38：参考图可恢复移除与历史任务保全

**Status:** ready-for-agent

**Resolution:** completed

**What to build:** 两个上传入口的参考图可恢复删除仅改变当前选择列表；进行中或结果待核对的历史任务保留冻结输入、状态与原PNG，不以历史任务阻止列表整理。已删除参考图不得用于新分析或转换。

**Blocked by:** 34

## 验收条件

- [x] 截图中的旧unknown分析可保留原状态同时移除参考图，提供恢复入口。
- [x] 正在执行的冻结请求及原PNG保留，原请求回写可继续核对，不重派发、不追加调用。
- [x] 删除后拒绝新分析和转换引用，恢复与保存重开一致，陈旧确认保护保留。
- [x] 两入口清楚说明可恢复移除及原任务独立，固定4325实际验证删除、恢复和返回。

## Comments

2026-11-03：实际复现“测试一下”工程source-image.png因旧分析unknown被拦截；新增集成回归在确认后应移入已删除列表断言失败。

2026-11-03：23/23相关回归通过；固定4325对用户原source-image.png验证移除、恢复、另一上传入口移除、刷新重开及恢复入口。38张登记原PNG摘要一致，11个其他工程JSON不变；目标仅变更revision、referencePlanning中的deletedAt与referenceOperations，原unknown请求保持。见[验收证据](../evidence/38-reference-removal-with-pending-analysis.md)。
