# 完整工作流收口集成验证

基线：`8c1ac4b6ba300b51ab9bf5953e53d94168fb605c`。固定交付 `d64d5616cfeb9753bbade373dcb2defdd33ecea1` 直接快进合入，无冲突；已有中文提交及项目钩子配置保持。

本次前端调整涉及参考卡可读来源、分析反馈与普通文字标题、批次候选标签和返回、装配动作初始禁用、局部checkbox样式，以及导出与完整备份的异步焦点。

七个变更JavaScript模块语法检查通过：`assets-management.js`、`batch-visual-creation.js`、`export-panel.js`、`portable-project.js`、`reference-planning.js`、`scene-assembly.js`、`visual-drafts.js`。`git diff --check 8c1ac4b..HEAD` 通过。01–16任务文件相对基线保持，16份完成标记保留；17保持待root实际验收。

## 最终装配补验

[本轮精确日志](final-workflow-integration.log)：3项通过，0失败。

```text
node --test --test-reporter=spec --test-name-pattern='首次打开无批次制作时装配动作|导出完成或失败恢复原操作焦点|完整备份完成及保存失败恢复操作焦点' test/editor/continuous-workbench.test.js test/editor/export-panel.test.js test/editor/portable-project.test.js
```

- 首次打开无批次制作，异步读取前四个装配动作禁用，读取后继续禁用，保持零装配写请求。
- 导出成功与真实工程冲突失败后恢复可见操作焦点；主动移焦、关闭及迟到完成保持当前会话。
- 完整备份成功与实际文件保存失败后恢复操作焦点；主动移焦、返回和迟到完成保持当前界面。

测试使用完整真实编辑器模块、临时HTTP工程服务和可见状态，服务使用 `listen(0)`，外部提交受控。普通Node验收使用既定提升权限避开Windows沙箱临时存储限制。

固定交付已有同次177项受影响组合及正式完整清单4项结果，见 [17收口证据](17-workflow-closeout.md) 和 [最终验收矩阵](17-final-validation-matrix.md)。本轮快进没有共享冲突，补验上述三项最终装配场景，分别记录既有结果与本轮检查。

root继续在固定 `http://127.0.0.1:4325/` 复验本轮参考卡、标题与缺图反馈、checkbox、候选待选返回、导出与备份焦点，以及常用／较小窗口的滚动和键盘。17完成标记由root按实际结果记录。

本轮未启动或重启产品服务、未操作浏览器或真实图片／聊天，未处理现有未跟踪截图与临时目录。
