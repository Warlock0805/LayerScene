# 08: 主界面布局与视觉统一

**What to build:** 制作者在独立网页和 Codex 窄侧栏都能快速找到工程、界面和当前阶段的操作，主要工作面积留给画布。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 5、6、7、8

- [x] 顶部单独显示工程名、返回工程列表、保存状态、风格、工程任务和更多。返回前可以确认或取消，取消后保留正在工作的界面、选中对象及输入。
- [x] 左栏顶部固定排序和待确认及需处理筛选，底部固定新建界面、删除界面、重命名。中间列表可滚动查看缩略图、长名称和已删除界面，操作后筛选及选中状态正确。
- [x] 在宽网页和窄侧栏实测折叠图标、首次展开或收起、手动选择记忆及切换界面。窄窗口仍可浏览节点、收起详情和操作底部工具。
- [x] 采用和适配摘要在当前界面集中展示一次。「查看更多」可达。底部明确分组图版视图、当前界面和就绪后的工程交付，原图、尺寸、分层、单页导出、尺寸预览与阶段操作可达。
- [x] 「更多」按创作、工程管理、设置和历史兼容分组。同一作用域无同时重复的操作，切换任务状态后可用操作及禁用原因准确，调整提示文案不改变行为。
- [x] 对照宽窄窗口截图核对深色背景、字号、边框、间距、按钮高度、图标及键盘焦点。主次操作与危险操作可辨，成功提示短暂显示，冲突和失败持续可查。

## Comments

2026-12-12 验收通过。实现见 `af0680be`，合并工程保存、打开和图版操作后在 `338c5a1f` 复核。共用编辑器使用临时工程、隔离 HTTP 服务和独立 Edge 配置。窄侧栏按浏览器视口模拟。

- [1366 × 768 界面导航](../evidence/08/wide.png)显示原图缩略图、长名称、当前界面与分组操作。滚动 13 个界面时排序及底部操作的纵坐标不变。460 和 1280 像素视口复测首次展开、收起图标、重开记忆和切页。返回工程列表前可取消并保留文字草稿、选中图层，确认后回到列表。
- [390 × 720 图版画布](../evidence/08/narrow.png)核对键盘焦点、背景、字号、边框、操作高度及主次按钮。可定位并收起节点详情、打开「查看更多」、缩放和调整画布尺寸。画布高度超过视口一半。[更多菜单](../evidence/08/menu.png)按四组展示，打开时可见的界面设计操作只有一处。未采用图版时定位按钮说明原因。
- `page-sorting.test.js` 与 `project-style-sample.test.js` 核对结果待核实、待审整图、自然排序和新建后的选择。`page-deletion.test.js` 核对确认、取消、恢复和最后一个界面的保护。`image-version-adoption.test.js` 从具体保存版完成三个画幅确认、工程交付及双包复用。初轮列表、删除和采用共 18 项通过。
- 成功提示 3.2 秒后自动收起。保存失败超过 3.4 秒仍可见。独立双窗口提交旧文字及布局时保留输入并提供核对入口，延迟成功回执保留较新的失败状态。
- 合并后下列两组复测分别通过 10 项和 2 项。可将 `LS_NAV_SHOTS` 指向独立输出目录复取三张截图。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-name-pattern='导航缩略图|界面列表按画布宽度|窄栏从分层|真实窄窗用键盘|两个主工作区共享当前|工程筛出待确认页|真实新建页面|左侧两种排序|页面删除界面|采用分层保存版后' test/editor/two-workspaces-browser.test.js test/editor/workflow-workspace.test.js test/editor/project-style-sample.test.js test/editor/page-sorting.test.js test/editor/page-deletion.test.js test/editor/image-version-adoption.test.js
node --test --test-name-pattern='并发窗口提交旧文字|延迟回执不能覆盖' test/editor/two-workspaces-browser.test.js
```
