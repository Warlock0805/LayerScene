# 05 · 组件观察实测

2026-12-01，使用 `test/fixtures/image-component-analysis.png` 的原字节副本作为 640 × 360 签到页。`black-white-pair-ui-assets` 的 `validate-list` 和 `validate-series` 验证同目录的三项五列清单。当前画布素材目录保存 [观察记录](05-component-source/observations.json) 和 [原权威清单](05-component-source/签到(组件列表).md)。

- `layerscene_component_observation.prepare/publish` 绑定签到原图 SHA-256 与修订。真实 Codex 右侧显示源图、C01/C02 可点框、C03 位置待补充、普通固定文字「确认」与 C02 艺术字「签到」。点击 C03 并复制定位，画布 URL 保留源版本、修订和组件 ID。
- 以复制定位回到同一清单，按原 skill 先备份 `签到(组件列表).rev-1.md`，再修订 C03 的底边归属和观察坐标。原 skill 重新校验通过。右侧修订 2 显示 C03 真实框和新边界，修订 1 仍可查看备份和原先待补充状态。
- 文件交付临时预览同时显示源图和清单，提供原清单下载，点击「返回画布」回到原 640 × 360 界面，工程页数保持为二。另一页选用 [04 正式视觉稿](04-single-restyle-smoke.md) 后，组件观察默认选中该版本，同时可切回原图。
- 识别和修订由本次开发聊天按原 skill 实际处理测试文件；接口由集成插件命令行调用，查看、点选、复制定位和返回均在真实 Codex 内置浏览器完成。
