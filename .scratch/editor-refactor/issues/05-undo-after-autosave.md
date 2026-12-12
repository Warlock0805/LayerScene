# 05: 自动保存后的撤销

**What to build:** 美术人员在节点分层中删除已有图层，经过自动保存后仍能撤销和重做，在关闭前可以处理尚未保存的更改。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 44

- [x] 打开包含已编组图片和普通文字的分层稿，删除一个已有图层并等待自动保存成功。通过按钮和快捷键分别验证撤销、重做可用。
- [x] 撤销后核对被删图层的素材版本或文字样式、位置、尺寸、旋转、层级、编组、显隐及原有业务关联，保存后重开内容一致。
- [x] 连续编辑跨过多次自动保存后，按操作顺序撤销和重做。撤销后另做修改时，过期的重做路径不会覆盖新编辑。
- [x] 模拟自动保存失败，保留当前编辑和可撤销记录。关闭时可继续编辑、重试保存或明确放弃未保存部分，返回正确图版。

## Comments

2026-12-12 验收通过。基线 `8876e8a3` 在删除已有图层自动保存后禁用了撤销。保留历史后，原有图片的素材归属校验仍会阻止保存。恢复同一节点的已核对图层与素材后，删除、撤销、保存和重开均通过。

- `test/editor/image-version-restoration.test.js` 在临时工程生成带组件清单的分层还原稿。删除组内图片并等待自动保存，通过按钮和快捷键撤销与重做。再次保存后逐项比对完整图层、分组、还原依据、素材版本与 PNG 字节，关闭重开核对旋转和显隐。
- `test/editor/image-version-layered.test.js` 在临时工程中暂时移走保存版目录，核对自动保存失败、继续编辑和撤销、关闭时重试失败、恢复目录后重试成功、明确放弃未保存删除及回到原节点。另测来源跨节点和关联数据变动时拒绝恢复。
- 隔离 Edge 通过真实鼠标和 Ctrl+Z、Ctrl+Y 复现了自动保存后焦点离开分层窗口的问题。焦点恢复后，编辑文字、删除、跨两次自动保存按序撤销和重做、撤销后输入新文字、再次自动保存和重开均通过。

回归命令 `node --test --test-concurrency=1 test/editor/image-version-layered.test.js test/editor/image-version-restoration.test.js` 共 24 项通过。补充校验 `node --test --test-name-pattern='恢复图层只继承' test/editor/image-version-layered.test.js` 通过 1 项。浏览器命令 `$env:npm_lifecycle_event='test:browser'; node --test --test-name-pattern='隔离 Edge 跨多次' test/editor/image-version-compare-browser.test.js` 通过 1 项。

2026-12-12 集成复验。`b63af836` 在 `test/editor/image-version-layered.test.js` 复验新增图层首次保存前换图、保存后再次换图、删除后自动保存和撤销再保存，核对组件标识、图层属性及换后的 PNG 原始字节。`image-version-restoration.test.js` 复验已编组图片的撤销、重做和普通文字均通过。
