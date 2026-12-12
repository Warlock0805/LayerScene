# 21: 合并两套分层编辑器

**What to build:** 美术人员从「编辑工程分层」和「编辑此节点分层」进入同一套全屏编辑工具。标题和反馈明确当前写入对象，工程与节点分别保存。

**Blocked by:** [05 自动保存后的撤销](05-undo-after-autosave.md)、[06 保存后即时导出](06-export-after-save.md)。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 42、44、45

- [x] 两个入口共用画布缩放、平移、图层列表、属性面板、多选、拖动、排序、编组、解组、锁定及显隐操作。用同一组图层在两处执行相同步骤，核对布局和可用操作一致。
- [x] 工程分层提供左侧界面切换，节点分层锁定发起图版。仅有整图时可用作单一底图并叠加图片或普通文字。切换界面或关闭前能处理未保存修改。
- [x] 两处按钮与快捷键均明确为撤销和重做。跨自动保存删除、恢复和重做图层后，重开检查图层内容、编组及绑定。锁定对象拒绝不允许的操作并提示原因。
- [x] 工程保存只改变目标工程界面。节点普通保存和自动保存更新同一节点的最新版，保持位置与连线。核对原任务、派生、采用和交付所用版次仍可追溯。
- [x] 选择「保存为新节点」只生成一个独立后继，父版次正确且新节点被选中。保存失败保留输入，关闭后返回原视图。两个入口均通过上述行为验证后再撤去重复编辑实现。

## Comments

### 2026-12-12 工程和节点共用分层编辑验收

`0a66ffe3` 与 `73525076` 将图层工具、选择状态、属性与文字表单、画布手势和键盘操作接入同一组组件。工程沿用界面编辑和工程修订保存，节点沿用当前节点的自动保存、普通保存与另存后继。

- 用同一组三个文字层分别从「编辑工程分层」和节点分层入口多选、编组、上移、隐藏、锁定、解除锁定、解组、撤销和重做。锁定时显示解锁原因，解组和删除不可用。保存后从服务分别读回两处层序，工程保存时原节点版次保持不变。
- 隔离 Edge 在两处均以中键平移 37 × 19 像素，适合窗口后放大至 125%，拖动 25 像素核对设计位置变化 20 像素。通过 Delete、Ctrl+Z、Ctrl+Y 和 Ctrl+S 验证删除、恢复、重做、保存与返回，按实际写入对象读回位置。输入框保留原生文字撤销。
- 工程分层切页前分别保留草稿、继续编辑、应用后保存并切换。核对标题和保存反馈中的界面，独立重开只改变目标界面。普通重开从图版画布进入分层，核对两张图片的位置及尺寸。窄栏保存失败后继续编辑和保留草稿返回均可用。
- 节点从整图开始，添加图片和独立文字。已有编组图片删除并自动保存后，撤销和重做保留具体素材、编组与组件关联。保存失败保留输入，重试及放弃未保存项均能返回。关闭后立即重开读取最新内容。
- 普通和自动保存后可立即单页导出。另存只增加一个后继，核对选中状态、父版次、原节点坐标、迟到改图所用输入及原采用和两版交付回执。改图使用受控回执。

定向回归使用临时工程服务与隔离 Edge。节点与工程分层共 27 项通过。以下命令按验证范围列出。

```powershell
$env:npm_lifecycle_event='test:browser'
node --max-old-space-size=512 --test --test-concurrency=1 --test-timeout=65000 --test-name-pattern='两种分层|图版分层的撤销|隔离 Edge 跨多次|节点分层保存后|旧缩略图迟到后|自动保存失败后|分层编辑关闭确认|分层编辑快捷键|节点删除已编组|节点图层多选|普通保存及另存|从分层节点发起改图|独立另存两个分支|从节点进入固定画幅|从整图打开底图' test/editor/image-version-layered.test.js test/editor/export-browser.test.js test/editor/image-version-compare-browser.test.js test/editor/image-version-restoration.test.js test/editor/image-version-adoption.test.js
node --max-old-space-size=512 --test --test-concurrency=1 --test-timeout=65000 --test-name-pattern='真实浏览器连续导入独立图层|窄栏从分层编辑|工程分层切换界面前|实际界面脚本提供图层删除|切换已有页面后文字|真实浏览器下载单个图片|图版画布和分层编辑各自恢复|工程写入期间|并发窗口提交旧文字|较新修订保留属性草稿' test/editor/two-workspaces-browser.test.js test/editor/canvas-workbench.test.js test/editor/deletion.test.js test/editor/export-browser.test.js test/editor/image-version-canvas.test.js
```
