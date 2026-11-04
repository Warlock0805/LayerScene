# 批次阶段与删除核对焦点联合验证

## 集成范围

2026-11-04 在 `codex/workspace-unification` 的 `358f4fa5fd9eb64602d8034bab63d0f101a9d644` 基线上顺序合入以下固定交付：

| 任务 | 来源提交 | 合并提交 |
| --- | --- | --- |
| 12 批次总览、步骤及统一设置焦点 | `f1f1a524cbf0437d782eea917fa47cbbe5f036c8` | `70706c38f86fde3bf684de6a4159222d0743a29e` |
| 15 删除核对弹窗安全焦点 | `3be0355506cee1a651cc1ec85a43806d767cde00` | `26753e4b8f900f756b75f2248cfbc58c6a8de119` |

批次明确切换阶段后聚焦当前可见标题，原操作控件仍有效时恢复该控件焦点；使用统一设置移除原按钮后聚焦设置标题。删除核对完成、阻塞、HTTP 失败、重新选择或执行失败后聚焦可用的取消按钮，保留弹窗键盘循环与返回入口。基线中的组件制作与测试夹具保存排空规则继续生效。

## 自动验证

在最终合并提交 `26753e4` 上，通过真实编辑器模块、临时工程和真实临时 HTTP 服务执行以下最小联合场景。测试以 `listen(0)` 分配动态端口，外部返回使用受控边界。

```text
node --test --test-name-pattern='生成总览和步骤切换|批次打开及共享|新批次默认选择|删除范围核对切换|核对(HTTP失败|成功)后焦点|核对存在阻塞时聚焦' test/editor/batch-visual-creation.test.js test/editor/batch-visual-overview.test.js test/editor/batch-resource-deletion.test.js
tests 11 / pass 11 / fail 0
duration_ms 3706.948
```

日志：[联合验证通过记录](phase-focus-integration-green.log)。

- 批次初次打开、共享／单图设置应用与取消均返回可见安全控件；总览、确认后结果阶段及步骤切换聚焦对应标题。
- 生成总览保持明确选择的成员、一次调用上限和冻结摘要；确认前批准为 0，整条焦点及键盘返回场景外部派发为 0。
- 冷重开继续使用冻结总览成员；排序与导航保持原范围。
- 删除、恢复和永久删除核对成功及 HTTP 失败均聚焦取消，核对本身保持工程状态；Escape 返回原触发入口。
- 阻塞时确认控件保持禁用，Tab／Shift+Tab 在可用控件间循环，取消与重新选择均保持返回链路。

首次在受限沙箱执行时，11 项均在临时 HTTP 建连处遇到 `connect EACCES 127.0.0.1`，日志见[沙箱连接记录](phase-focus-integration-tests.log)。随后在批准的临时 HTTP 验证权限下执行同一命令，得到上述 11/11 结果。

本波涉及的两个产品 JavaScript 文件与两个测试文件语法检查通过；`git -c core.whitespace=cr-at-eol diff --check 358f4fa HEAD` 及两个固定来源提交的祖先关系检查通过。

## 产品验收归属

任务 12 与 15 的专项红绿证据分别见[批量创作验证](12-batch-import-creation.md)及[删除恢复验证](15-deletion-restoration.md)。固定 `http://127.0.0.1:4325/` 的真实浏览器焦点、键盘、布局和返回复验由主代理完成，任务完成状态由主代理按最终验收维护。
