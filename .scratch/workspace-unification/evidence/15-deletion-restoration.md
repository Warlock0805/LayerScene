# 删除与恢复统一验证

## 交付路径

- 页面列表的单项删除、批量删除及已删除页面恢复／永久删除，均进入同一范围选择与核对界面。
- 素材管理的组件版本、参考图使用同一界面，已删除条目集中在“已删除素材”，支持单项和批量恢复／永久删除。
- 核对后冻结实际成员、工程修订、摘要及操作标识；排序保持勾选、数量、摘要和身份。删除／恢复成功即保存，取消保留当前列表，失败显示原范围重试依据。
- 原单项清理中断记录沿原 `resourcePurges.input` 继续，新清理沿 `resourceBatchOperations.input` 继续。冷重开与后到条目不扩大原成员。

## 红绿证据

测试边界为真实编辑器模块 → 真实临时 HTTP 应用服务 → 可见反馈、工程读取及原 PNG 文件；仅使用临时测试工程。

| 行为 | 实施前失败 | 修复后结果 |
| --- | --- | --- |
| 新建 10-奖励、2-主页、1-登录后自然排序并刷新任务进度 | 点击显示“2-主页”的按钮后进入“10-奖励” | 按页面 ID 更新进度，标签、任务状态和点击目标一致 |
| 单项组件删除与恢复 | 单击后未进入范围核对且未保存 | 同一核对器预选单项，取消保持，确认后冷重开状态一致 |
| 参考图删除与恢复 | 原专用确认没有统一成员选择 | 统一已删除素材、冻结原图和历史请求保持，恢复保存失败保留原状态并可重试 |
| 旧单项永久清理中断 | 统一核对器未锁定原单项操作 | 原 input 与摘要继续，完成原 resourcePurges 记录 |
| 清理中断后撤销同一组件 | 已部分清理的组件被恢复为活动素材 | 相关撤销被拒绝且原工程保持；无关文字编辑仍可撤销；原范围继续成功 |

## 已验证范围

- 单项与批量取消、删除／恢复保存、页面至少保留一页、在途与待核对页面阻塞。
- 组件跨页实例、版本绑定、原 PNG、文字、锁定与分组规则、编辑历史保持。
- 参考图可恢复删除保留冻结原图和原请求。原 unknown 分析记录的永久清理继续展示不可读取原图的历史影响，不自动取消或派发请求。
- 全部所选引用、正式风格、已删除页面引用、工程修订、原文件摘要与路径保护；任一阻塞保持整批及文件。
- 自然排序和创建时间排序、核对后排序、成员勾选／数量／摘要保持；页面进度按 ID 刷新。
- 原范围保存失败、终态保存失败、部分清理、冷重开、后到参考图、单项交叉操作及历史操作保护。
- 多项页面、组件与参考图恢复后保存并冷重开，成员与原页面顺序保持。

2026-11-04 自动回归：98 项通过、0 项失败（16.856 秒）。命令如下：

```text
node --test test/editor/batch-resource-deletion.test.js test/editor/page-sorting.test.js test/editor/page-deletion.test.js test/editor/project-reference-deletion.test.js test/editor/resource-purge.test.js test/editor/deletion.test.js test/editor/assets-management.test.js test/editor/host-routing.test.js test/editor/layers-and-history.test.js test/editor/project-service.test.js
```

相关测试：`batch-resource-deletion`、`page-sorting`、`page-deletion`、`project-reference-deletion`、`resource-purge`、`deletion`、`assets-management`、`host-routing`、`layers-and-history`、`project-service`。

## 集成复验

已合入集成提交 `43d48af2df7cf699444a142d0644d64168db8331`；代码自动合并，能力文档同时保留批量创作与删除恢复接入约定。

在上述 98 项回归基础上加跑 `batch-visual-overview.test.js` 与 `batch-image-import.test.js`：105 项通过、0 项失败（15.599 秒）。验证共享页面列表、批次成员冻结与原图导入仍与统一删除恢复协作。

## 产品验收

固定 `http://127.0.0.1:4325/` 的真实浏览器验收由 root 执行：确认和取消、对话框焦点及 Tab／Escape、较小窗口滚动、素材已删除列表、页面选择和画布返回。永久删除仅操作临时工程。

## 确认阶段焦点验证

核对完成、核对受阻及核对 HTTP 失败后，焦点明确落到当前弹窗内可见且启用的“取消”；重新选择和执行失败也恢复到该安全控件。焦点切换不确认或执行删除。Tab／Shift+Tab 继续在可用控件间循环，Escape 关闭后返回原触发按钮。

真实编辑器 → 临时 HTTP 红绿验证：修复前，点击核对后 activeElement 仍为隐藏的 `batch-delete-preview`；修复后聚焦 `batch-delete-cancel`。专项回归 `node --test test/editor/batch-resource-deletion.test.js` 共 30 项通过，涵盖 delete／restore／purge 的成功及 HTTP 失败、阻塞、重新选择、执行失败、原清理自动核对和键盘返回链路。真实浏览器复核由 root 在固定地址完成。
