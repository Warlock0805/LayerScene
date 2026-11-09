# 副本数值编辑的关闭效果核对

## 基线与实际差异

独立修复分支已同步 `87870f085a6f8b925a1b4b8bdbd5128f4c24d942`。本次范围为离线 `reward-delivery-check.mjs`、其公开 CLI 回归与说明，产品运行源码保持。

真实只读证据为 `execution/reward-takeover-20261109/21-delivery-input-native-path.json` 和 `21-delivery-result.json`。原检查14项中前13项通过，最终副本数值编辑隔离项失败。对已保全的副本导入和冷重开快照仅提取页面差异：目标 `pages[3].instances[5].content` 从“金币 +100”到“金币 +200”，其 `style.gradient/shadow/stroke` 从缺省变为 `null`；其他页面属性没有差异。原始快照、备份、PNG 与真实工程保持原字节。

正式协议依据：`src/editor/project-service.js` 的 `validateText.effect` 接受键缺省或值为 `null`；`public/editor/app.js` 属性表单关闭三种效果时明确提交 `null`；`public/editor/text-renderer.js` 将两种表示均作为关闭处理。目标数值层的原始对象深比较错误地将合法关闭表示差异当成额外编辑。

## 反馈与排序假设

公开边界为 CLI，只使用独立临时合成产物。夹具在副本中将数值改为“金币 +200”，同时显式保存三项关闭值，再保全对应冷读快照和副本持久文件。

```text
node --test --test-name-pattern='副本仅改数值且将原关闭文字效果显式保存为null时通过' .scratch/workflow-reliability/execution/reward-delivery-check.test.mjs
```

修改检查器前红灯：1项失败，2206ms；只有最终隔离项失败，期待 CLI 退出码0，实际1。

红灯后展示三项可证伪假设：

1. 目标关闭效果的对象深比较误判；仅将目标层两侧三个关闭键规范化后，CLI 应通过。
2. 另有非目标、非空效果或布局变化；仅规范化三个关闭键后仍应失败。
3. 副本持久文件、冷读快照或资产不一致；目标比较之前的严格持久与资产检查应失败。

单变量探针仅在两份比较用内存副本里，按原目标层 ID 定位数值文字，将其三项值严格为 `null` 的关闭键删去。该用例随后1/1通过2068ms，支持第一项。既有持久文件比较、导入副本与原页比较、原工程事后比较、备份与布局逐层比较保持严格。

## 完整定向验证

```text
node --test .scratch/workflow-reliability/execution/reward-delivery-check.test.mjs
```

28/28通过，25099.7ms，0失败、取消和跳过；包含20个顶层用例及8个子用例。

- 目标层缺省到 `null`、`null` 到缺省，两种关闭表示均通过。
- 目标层三种非空效果，以及 `false`、空对象等非法效果继续拒绝。
- 非目标文字的关闭键表示变化继续拒绝。
- 目标位置、字号及其他额外样式键变化继续拒绝。
- 原15项继续覆盖完整产物、缺证据、精确主体映射、微小偏移/缩放、全透明图、区域外RGBA、文字、原PNG、独立副本自有素材及原工程编辑隔离。

`git diff --check` 通过。真实产物的重新运行由主代理在独立审查后沿原输入执行，既有失败结果保留；本记录不将合成 CLI 通过替代实际生成或视觉质量结论。
