# 23: 多画幅适配与正式双交付

**What to build:** 审核者在全屏窗口逐界面确认三个画幅，交付负责人按已确认的具体版次和范围生成美术与程序两份可独立使用的交付包。

**Blocked by:** [04 交付文件核验](04-delivery-file-verification.md)、[10 全屏预览与图片对比](10-fullscreen-image-comparison.md)。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 47、48、49

- [x] 从当前界面进入尺寸预览，使用左侧列表切换界面，核对设计画幅和三种目标画幅。适配确认绑定所选保存版，关闭后恢复发起位置。
- [x] 预览或保存较新稿时保留已确认定稿的依据。明确采用新稿后，按该版重新核对所需清单、布局和适配确认。缺项提示可定位到受影响界面。
- [x] 区分单页导出、联调预览、工程备份和正式双交付。就绪后可选择全量或明确的部分范围及目录，确认前核对纳入项，未就绪项的原因可见。
- [x] 从网页和聊天对同一请求重复确认时只生成一份有效交付及对应回执。回执能找回两包、实际界面范围、图版和适配依据，取消时保持此前定稿。
- [x] 在独立位置重开美术工程并编辑图层和普通文字。仅用程序包内容还原每个交付界面的三种画幅，对照已确认预览核对布局、素材与版本。缺件或错版按当前实际可用性提示。

## Comments

### 2026-12-12 · 适配确认与正式双交付验收

- 先复现已就绪页选择联调预览却生成正式回执、交付缺项无法定位、刷新后待补稿被误选。联调与正式选页现使用不同交付编号，联调美术稿与程序包保留实际适配依据，取消交付保持此前定稿。刷新时按当前可选范围核对原选择。
- 隔离 Edge 从当前界面进入全屏尺寸预览，切换至尚缺还原稿的界面再切回，逐张取出设计画幅和两个典型尺寸的真实合成预览，确认后按 Esc 返回原按钮。整批交付显示缺项，选页正式交付纳入 1 页、排除 1 页。两个包分别复制到独立目录，美术包在独立临时工程库导入、移动图层、修改普通文字、保存并重开。浏览器切换至空白页，仅用程序包内布局、PNG、文字样式和适配显示框重绘该页，三个画幅的 PNG 均与审核时预览及包内对应预览 SHA-256 一致。
- 在 PowerShell 设置 `$env:npm_lifecycle_event='test:browser'` 后运行 `node --test --test-concurrency=2 --test-name-pattern="从尺寸预览选页|正式回执逐包|就绪界面生成|普通保存及另存保留历次交付|采用分层保存版后|从原工程选择待补页|从原画布打开双交付|工程交付可以从缺项|尺寸预览从左侧|三画幅实际合成|恢复后首次采用和正式双交付" test/editor/batch-workbench-component-assets.test.js test/editor/image-version-adoption.test.js test/editor/project-restoration-review.test.js`，16 项通过。覆盖新稿保存和采用、历史回执、清单错版以及目录离线、素材被替换、缺少预览和恢复原件。
- `node --test --test-name-pattern="工程画布成组冻结原审核 PNG|就绪界面生成" test/editor/batch-workbench-component-assets.test.js test/editor/image-version-adoption.test.js` 通过 5 项。工程分层打开后可见属性面板，原请求通过本地聊天插件与网页交付接口重复提交复用唯一回执。使用隔离夹具和本地插件。另运行 `node --test --test-name-pattern="当前页导出冻结原图|一次交付的具体素材" test/editor/page-export.test.js test/editor/editable-delivery.test.js` 通过 2 项。
- 合入 `0b7ba62e` 后复跑「从尺寸预览选页」「工程交付可以从缺项」「尺寸预览从左侧」3 项通过。
