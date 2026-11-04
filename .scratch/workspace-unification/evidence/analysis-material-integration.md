# 工作台分析与材料组合验证

## 集成范围

在 `codex/workspace-unification` 的 `b40685d46f8bbda2ba377c9fefac0a4a0bd4c10c` 基线上依次合入固定提交：

| 任务 | 来源提交 | 合并提交 |
| --- | --- | --- |
| 03 组件分析与清单 | `82f6a6d` | `52dbc3d` |
| 02 创作组合补充 | `f8eb433` | `8fb0e34` |
| 05 风格选用组合补充 | `afd945a` | `5709d54` |
| 14 原任务恢复补充 | `1fef2a9` | `8c15066` |
| 04 素材保存保护补充 | `b8aa236` | `7e1b98f` |

能力映射保留组件分析与清单接口、制作宿主、风格消费和素材管理的当前约定。组件制作先读取原制作模块，再打开清单制作审阅；原任务定位保持只读。创作审批摘要统一使用“当前创作需求”，适用于文字与当前图片来源。

## 自动验证

2026-11-04 使用临时工程、真实编辑器模块与真实 HTTP 服务；测试服务通过 `listen(0)` 使用动态端口，外部聊天及图片返回使用受控边界。普通 Node 测试在授权环境执行。

```text
node --test test/editor/continuous-workbench.test.js test/editor/workflow-workspace.test.js test/editor/saved-styles.test.js test/editor/task-recovery.test.js test/editor/assets-management.test.js test/editor/analysis-closeout.test.js
tests 81 / pass 81 / fail 0
```

完整日志：[组合测试结果](second-wave-integration-tests.log)。

- 分析缺图、进入与轮询零派发、卡片和五列表共用新增合并保存、重开一致、普通文字归属及勾选范围保护通过。
- 制作宿主位于制作主标题后，打开时焦点为可见 `generation-back`；查看不批准或派发，明确制作才冻结原成员与预算。
- 素材管理的同页用途及主参考由创作实际消费；视觉稿选用、导航及冷重开不自动分析。
- `saved-style-use` 实际进入统一创作、选中目标风格并保留需求与布局；明确保存前工程输入保持。
- 任务中心原请求核对、结束等待、返回补存及只读定位通过；历史定位和轮询保持原身份与当前较新成果。
- 参考用途保存失败保留原记录与草稿；导入素材放置保存失败保持内存、画布与重开结果，恢复后同一操作仅新增一个实例。返回画布取消当前参考删除核对。
- 14 个相关 JavaScript 文件语法检查、`git -c core.whitespace=cr-at-eol diff --check b40685d` 及五个固定来源提交的集成祖先关系检查通过。

## 产品验收归属

固定 `http://127.0.0.1:4325/` 的实际浏览器布局、较小窗口、键盘、焦点、滚动及完整操作链路由主代理记录。本证据覆盖自动验证，任务完成状态沿各票的最终验收记录维护。
