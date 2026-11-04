# 删除恢复集成验证

## 集成范围

2026-11-04 在 `codex/workspace-unification` 的 `43d48af2df7cf699444a142d0644d64168db8331` 基线上，合入任务 15 固定提交 `4edddf9ebb3b22030b0222f3b44d6ab6f2f65b4b`，合并提交为 `0544022c309dd249ab0e0a17931e38eee5c765a4`。

页面、组件版本和参考图的单项及批量删除、恢复、永久删除共用范围核对和保存规则。清理中断沿原操作身份及冻结成员继续，相关历史操作受到保护；页面导航进度按页面 ID 刷新，保持自然排序后的名称、状态与点击目标一致。

## 自动验证

在上述合并提交执行真实编辑器模块、真实 HTTP 应用服务及临时工程组合回归。测试服务使用 `listen(0)` 动态端口，外部聊天和图片返回由受控边界提供。

```text
node --test test/editor/batch-resource-deletion.test.js test/editor/page-sorting.test.js test/editor/page-deletion.test.js test/editor/project-reference-deletion.test.js test/editor/resource-purge.test.js test/editor/deletion.test.js test/editor/assets-management.test.js test/editor/host-routing.test.js test/editor/layers-and-history.test.js test/editor/project-service.test.js test/editor/batch-visual-overview.test.js test/editor/batch-image-import.test.js
tests 105 / pass 105 / fail 0
duration_ms 19466.8154
```

完整日志：[删除恢复组合回归](deletion-restoration-integration-tests.log)。

- 单项与批量统一确认、取消、保存、冷重开及页面至少保留一页通过；在途页面与待核对任务继续受保护。
- 组件实例、具体素材版本、原 PNG、普通文字、锁定及分组规则、撤销恢复通过。
- 参考图冻结来源与历史请求保持，保存失败可按原范围重试；全部引用、摘要、修订与路径保护通过。
- 清理原范围持久化、部分清理、旧单项继续、冷重开、后到条目及相关撤销阻塞通过。
- 批量导入及创作总览与共享页面列表协作通过，原图、实际成员及批次冻结范围保持。
- 14 个变更 JavaScript 文件语法检查、`git -c core.whitespace=cr-at-eol diff --check 43d48af HEAD` 和固定来源提交的祖先关系检查通过。

另以临时 HTTP 服务读取 `batch-resource-deletion.js`、`assets-management.js`、`page-state.js`、`batch-visual-creation.js` 和 `app.js`，逐项验证响应成功、JavaScript 类型及内容与实际源文件一致，5/5 通过。静态路由沿现有 `server.js` 装配，VM 界面回归沿 `test-support/editor-page.js` 的真实模块顺序装载。日志：[静态模块交付检查](deletion-restoration-static-routing.log)。

## 产品验收归属

任务 15 的固定 `http://127.0.0.1:4325/` 真实浏览器确认、取消、焦点、Tab／Escape、较小窗口滚动及返回画布由主代理继续验收；完成状态按该票最终验收维护。
