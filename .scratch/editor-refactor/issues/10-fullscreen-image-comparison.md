# 10: 全屏预览与图片对比

**What to build:** 制作者可以在网页内放大单张图，或按自己选择的顺序对比同一界面的两张固定图版，并在独立网页继续查看。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent
**Resolution:** completed

[重构规格](../spec.md) · 用户故事 9、23

- [x] 由节点放大按钮打开全屏单图，验证完整显示、滚轮缩放、拖动平移和适合窗口。使用右上角关闭或 Esc 后回到原按钮与画布位置。
- [x] 从任意可用分支发起对比，选第二张时可平移缩放画布。限制选择同一界面的其他可用图版，取消选择后保留发起节点与原视口。
- [x] 左侧固定发起图版，右侧固定后选图版。首次各自完整显示，同画幅默认联动、异画幅默认独立，可手动切换。另一窗口保存新稿不会改变本次对比。
- [x] 从 Codex 右侧转到独立网页仍保持相同左右顺序和版次。读图失败时可重选或退出。宽窄窗口内用键盘关闭最上层后恢复正确焦点，来源失效时返回可用上级。

## Comments

2026-12-12 验收通过。基线 `8876e8a3` 可复现选图中单图关闭丢失选图、风格窗口抢先取消底层选图，以及窄窗口关闭按钮换行和返回焦点被底栏遮住。相应回归均已通过。

- `test/editor/image-version-compare-browser.test.js` 通过隔离 Edge、临时 HTTP 服务与工程副本验证 1280 × 900 和 360 × 800 两种窗口。节点单图可滚轮缩放、拖动、适合窗口，关闭及 Esc 返回原按钮。选图期间可平移和缩放画布。对比首屏截图核对两图四角，关闭后可直接再次发起对比并取消。
- 以 Codex 右侧使用的 `canvas` 地址进入共用编辑器，受控接收独立网页打开请求。另一个独立 Edge 配置先在左侧节点添加文字并保存，确认新图版已生成，再打开接续地址。当前对比与接续网页的左右版次和图片 SHA-256 均与保存前一致。宿主范围覆盖编辑器入口及接续地址，系统默认浏览器启动由测试接收器替代。
- `test/editor/image-version-compare.test.js` 与 `test/editor/image-version-canvas.test.js` 通过编辑器页面和临时服务验证同画幅联动、异画幅独立、手动切换、缺图重选、发起节点被另一窗口删除后的画布焦点，以及单图和风格窗口逐层退出。
- PowerShell 执行 `$env:npm_lifecycle_event='test:browser'` 后运行 `node --test --test-concurrency=1 test/editor/image-version-canvas.test.js test/editor/image-version-compare.test.js test/editor/image-version-compare-browser.test.js`，20 项通过。合入 `4b5c4d48` 后补充运行 `node --test --test-name-pattern="跨页" test/editor/image-version-compare.test.js`，1 项通过，确认切换界面后结束原选图。
