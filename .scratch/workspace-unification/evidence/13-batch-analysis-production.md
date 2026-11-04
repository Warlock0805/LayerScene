# 批量组件分析与制作验证

## 当前交付

- “组件分析”和“组件制作”在各自功能工具区提供处理范围：当前界面或已有导入批次。批量分析可明确选择导入原图或已选视觉结果；进入、返回、切换范围不派发。
- 批次逐图清单调用完整 `reference-planning`，共用源图标注、卡片和五列表、普通文字、修订、保存和草稿键。
- 批次逐图制作调用完整 `component-generation` 和 `continuous-production-review`。成员、具体合格版本复用、逐件预算、原批准路线和停止条件继续由同一单项界面处理；保存本图设置仅写批次覆盖。批次总览冻结实际清单、逐图成员、普通文字、具体合格版本、路线及预算后明确确认并执行。
- 导入批次结果与批量视觉结果显示后续状态说明；分析和制作从其唯一主导航设置范围。交付沿顶部导出，原请求操作沿任务中心。
- 未选用视觉结果的图项独立暂停，其他来源完整项继续。当前显式批量原图分析成为页面实际分析来源；后续视觉选用或新上传仍沿原版本保护生效。
- 自然排序只改变展示，逐图草稿、最后审阅范围、预算和冻结摘要保留；迟到的逐图设置保存不重新打开用户已离开的面板。

## 红绿记录

边界：真实编辑器模块 → 临时回环 HTTP 服务 → 可见反馈、工程状态及导出；仅外部聊天/图片返回受控。临时服务使用 `listen(0)`，没有产品服务或真实浏览器操作。

1. 唯一导航范围：红为导入结果仍存在 `batch-import-analyze-*`；绿为移除跨阶段按钮、从 `analysis-scope` 进入、主导航 active/expanded 正确且返回焦点回到组件分析。
2. 完整单项制作：红为不存在逐图完整制作审阅入口；绿为 `batch-component-production-b` 打开实际 `production-member-C01` 和 `continuous-member-budget-C01`，保存两次额度后总览合计三次，保存期间批准与派发均未增加。
3. 来源失效隔离：红为选用结果批量分析遇到未选用图后实际提交零项；绿为仅未选用图暂停，另一图提交一个独立分析请求。
4. 来源与清单一致：红为已选视觉稿后批量原图分析的单项页仍显示“视觉稿-1.png”；绿为显示实际原图并使用对应源图标注，组件名称与普通文字修订保存重开保持，另一图不变。
5. 草稿与迟到保存：红为逐图预算从两次返回后变为一次；绿为重开恢复两次，保存响应迟到时不切回已离开的图项。
6. 冷重开范围：红为只审阅图 b 后重开把图 a 再次勾选；绿为恢复唯一审阅图 b、一次预算与相同冻结摘要。

## 已运行验证

`node --test test/editor/batch-component-production.test.js test/editor/continuous-workbench.test.js test/editor/batch-image-import.test.js test/editor/batch-visual-creation.test.js test/editor/batch-visual-overview.test.js test/editor/workflow-workspace.test.js test/editor/scene-assembly.test.js`

99 项通过，0 失败。日志：[相关回归](13-related-regression.txt)。覆盖两种分析来源、完整逐图清单、单项与批次制作设置、混合复用与新增、逐图失败/未知、原批准幂等、迟到返回、冷重开、原文件保护及独立 PNG / 文字布局导出。

## 待集成验收

主代理在 `http://127.0.0.1:4325/` 核对实际布局、较小窗口、键盘、焦点与滚动；任务 13 尚不填写 `Resolution: completed`。合入最新集成后的验证另记本文件。
