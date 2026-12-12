# 03: 删除与重做保护

**What to build:** 制作者删除界面或末端图版节点时，能看到具体保护原因并定位关联工作。撤销可恢复原对象，重做按最新引用重新判断。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 17、18、30

- [x] 分别在整图改图、局部重绘、组件制作和结果待核对期间尝试单独或批量删除关联界面。受保护界面保留，可从提示找到原任务，迟到结果能回写原位置。
- [x] 先删除再撤销恢复普通界面，随后登记新任务并重做删除。重做被阻止，界面及任务仍可打开。任务结束且无其他保护引用后，合法删除可继续。
- [x] 逐项验证当前原图、当前采用节点、有可见或已折叠后继的节点、正式交付引用、待审核或待回接的来源均受保护。确认前新增引用时按最新状态阻止删除。
- [x] 删除可移除的末端节点后，画布、候选、批量总览和新制作来源同步更新。撤销恢复原版次、位置、连线与历史记录，重做再次检查引用。
- [x] 在隔离副本中区分界面恢复、资源永久清理与工程删除。工程删除沿用原工程级规则，备份默认保留，明确选择清理时仅涉及可核实归属的备份。

## Comments

2026-12-12 验收通过。实现见 `32cf9ebe`，合入批量导入历史修复后在 `a1fbb096` 复核。以下验收使用隔离临时工程、HTTP 服务、共用编辑器的浏览器边界替身和受控回执。

- `image-version-edits.test.js` 覆盖整图和局部重绘。原请求执行中，单删、批量预览和撤销后重做均受到保护。沿提示链接打开原任务，读回冻结底图。受控回执生成的后继仍连接到原节点，任务完成后原重做可继续。
- `canvas-component-production.test.js` 从删除预览到确认之间新增制作记录，确认被拒绝。结果未知、返回待审期间均保留原界面，回接同一合格 PNG 后可删除。`page-deletion.test.js` 验证待核对的迟到回执及解除保护后的重做。
- `image-version-adoption.test.js` 覆盖当前原图、采用版、可见与折叠后继、正式交付和新增改图任务，以及恢复原节点、位置、版次和来源。`canvas-restyle.test.js` 核对待审核及正式结果待回接的来源。`batch-visual-creation.test.js` 核对补审、重启、回执与批量总览。`visual-drafts.test.js` 和 `image-version-restoration.test.js` 核对删除后的候选、旧入口、新组件来源和历史清单。
- `node --test --test-concurrency=2 test/editor/project-reference-deletion.test.js test/editor/resource-purge.test.js test/editor/batch-resource-deletion.test.js test/editor/page-deletion.test.js test/editor/layers-and-history.test.js` 共 89 项通过，覆盖界面恢复、永久清理、工程级删除与备份归属。默认保留备份，明确选择后仅清理核对过的档案。
- 合并后对跨导入撤销、普通界面重做、折叠后继和各类在途任务复测 11 项通过。复测命令为 `node --test --test-concurrency=1 --test-name-pattern='重做节点删除会|分层稿和整图候选移除|界面删除复核|待核对回执|跨过批量导入撤销|删除页面保留其他页|独立补审未结束|未接回的旧换风格|组件制作期间' test/editor/batch-image-import.test.js test/editor/batch-visual-creation.test.js test/editor/canvas-component-production.test.js test/editor/canvas-restyle.test.js test/editor/image-version-adoption.test.js test/editor/image-version-edits.test.js test/editor/page-deletion.test.js`。
