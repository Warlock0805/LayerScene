# 09: 图版卡片与节点操作

**What to build:** 制作者在每个界面的独立画布上辨认图版、追踪分支、定位采用版，从节点详情直接选择可用操作。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 19、20、21、22

- [x] 添加原图版本建立独立起点。撤销和重做当前原图变更时保留旧原图及后继。新结果排列在真实直接输入右侧，单独参考图不产生错误连线，缺证来源明确标记。
- [x] 移动卡片、折叠分支、保存并重开，展开后位置与连线正确。分别定位当前原图和采用版时能找到被折叠的目标并选中。
- [x] 蓝色原图、黄色候选、绿色分层稿配合文字标记。选中其他节点时采用状态保持，采用节点又有新保存版时能分辨已采用的较早版次，同一卡片只显示一次采用状态。
- [x] 卡片优先完整展示缩略图，长名称可查看全文。右上角放大可用。节点详情直接展示适用的改图、局部重绘、对比、风格、组件、分层、采用和删除操作，受限操作有明确原因。
- [x] 宽窗口侧栏和窄窗口可收起详情均支持展开来源、具体版次、摘要及制作记录，复制完整标识、定位来源并返回。任务返回只更新对应节点，不抢走当前选中项。

## Comments

2026-12-12 验收通过。实现提交 `ae643ce1`。临时 HTTP 服务使用独立工程和受控 PNG 回执。

- `test/editor/image-version-original.test.js`、`image-version-canvas.test.js` 覆盖新增原图、撤销和重做、冷重开、缺证来源、拖动连线、折叠恢复、定位原图和已折叠采用版、单图放大与关闭返回。
- `test/editor/image-version-adoption.test.js` 验证选中其他节点后，候选卡片仅显示一次采用状态。分层稿普通保存后仍标明已采用较早保存版。核对节点操作及删除、对比、保存风格的受限原因。
- `test/editor/image-version-edits.test.js` 将第二版原图同时用作第一版改图的参考图。第一版结果返回后，唯一连线来自第一版，结果在其右侧。第二版选中状态、展开的原请求、冻结底图入口和焦点保持。
- `test/editor/image-version-canvas-browser.test.js` 使用隔离 Edge 在 1380 × 900 和 420 × 900 验证三种卡片的颜色、文字与缩略图显示，核对长名称、完整版次、来源摘要、记录与回执、定位来源后返回原视口、收起详情。剪贴板写入隔离在测试页，同时验证拒绝写入时可手动复制。用例已接入 `npm run test:browser`。

首轮图版七个测试文件共 58 项，57 项通过，自动保存后撤销新增图片的用例失败。同步重构分支后在 `ecbb5626` 串行复测该用例、冻结来源、采用与删除、旧换风格原请求、对比取消、旁支回执和宽窄窗口，共 8 项通过。同步工程保存和界面设计入口后在 `2f7dee5f` 复测下列 3 项通过。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-concurrency=1 --test-name-pattern='宽窄窗口从分支|图版详情按素材|旁支任务返回' test/editor/image-version-canvas-browser.test.js test/editor/image-version-adoption.test.js test/editor/image-version-edits.test.js
```
