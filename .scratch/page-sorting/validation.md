# 页面列表排序验收

日期：2026-11-04。产品地址：`http://127.0.0.1:4325/`。

## 自动化验证

54 项测试通过，0 失败，耗时 6.149 秒。

```powershell
node --test test/editor/page-sorting.test.js test/editor/pages-reuse.test.js test/editor/page-deletion.test.js test/editor/batch-image-import.test.js test/editor/batch-resource-deletion.test.js test/editor/scene-redesign.test.js test/editor/workflow-workspace.test.js
```

排序专项覆盖名称自然排序、同名及同时间的稳定排列、创建时间从早到晚、旧页面顺序回退、源数组保持、创建时间保存重开与删除恢复、当前页与保存状态保持、排序后的正确页面导航、新建页面沿用排序、刷新记忆及工程间隔离。

## 实际产品验证

工程“test test”已保存，在固定地址更新服务并刷新：

- 默认创建时间顺序显示“页面 1、1-Loading、1-Loading_等待登录、10-宝石详情”。
- 切换名称后显示“1-Loading、1-Loading_等待登录、2-仙身_筛选弹窗、2-仙身主页、3-…”；`10-` 位于 `5-` 后面。
- 两种排序切换时当前页保持“页面 1”，工程显示“已保存”；切回创建时间还原原列表顺序。
- 名称排序刷新后保持，点击“2-仙身主页”打开对应 720 × 1280 界面，源图可见。
- 最终保留名称排序。截图见 [name-sort.png](name-sort.png)。

旧页面的精确创建时间未被记录，不补造日期；按创建时间时保留其已保存顺序。新建工程、普通新建与批量导入页面，以及独立重新设计页面记录实际创建时间。
