# 20: 组件制作与分层还原

**What to build:** 组件制作者依据已确认清单制作、审核和补齐指定成员，也可复用已有合格素材，再从对应整图生成可继续编辑的分层还原稿。

**Blocked by:** [19 组件观察与清单整合](19-component-observation-and-list.md)。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 40、41

- [x] 从组件观察选择成员，确认实际源图、清单修订、制作路线、逐件与总体调用上限和停止条件。可查看每件素材的返回、审核、返修与历史记录，合格独立成员可继续推进。
- [x] 选用已有合格 PNG 时核对成员、来源和具体版本，明确确认零新增生图。核对实际新增图片调用为零，失配项提示补正，原素材保留。
- [x] 对失败成员执行允许的补缺或独立后继操作时，保留原失败结论、前驱与后继关系、各自批准和消耗，避免改写已完成成员的版本。
- [x] 用户明确生成分层还原稿后，后继连接到实际使用的整图版次。重开可独立编辑组件实例、普通文字和布局，采用需另行明确操作。
- [x] 同一输入重复接续打开同一成果。原还原节点已移除时按原规则恢复原节点、保存版次和位置，恢复可撤销和重做。失败后能回到对应清单及原请求。

## Comments

2026-12-12 验收通过。制作范围、PNG 版本和原请求核对见 `635a5560`。合入 `0b015d33` 后在 `de2024da` 串行验证 21 项，隔离 Edge 的还原编辑与重开另通过 1 项，用例见 `0e3479b8`。共 22 项通过，0 项跳过。随后合入工单 15 的批量设计改动，核对其样式和页面数据改动仅涉及批量整图设计。

- 从图版进入组件观察，首次失败即停时两件上限各 1 次。额度内续作时透明优先、单图上限分别为 6 和 4 次，本批上限 8 次。重开核对实际图版、清单摘要、路线、逐件上限和停止条件。制作聊天拒绝不符合已冻结确认的契约。受控账本在未知、补存、待审、合格阶段沿用同一调用记录。失败候选可复制原请求标识，插件核对后返回同一清单修订、成员和原失败图片。
- 同一清单三件审核 PNG 字节相同，选择 C02 与 C03 后核对各自的版本。将 C03 版本用于 C02 返回 409，保留原批准。明确确认零新增调用后并发接续只产生一次有效派发，核对复用回执、原制作请求、逐件阶段记录和审核图片，新增图片调用为 0。独立后继的原批准和新增批准分别记录，核对失败各消耗 1 次、提前交付、补缺版本重开及独立成员继续装配。
- 隔离 Edge 从原图生成后继，核对父节点、具体版次和摘要。将底板 X 改为 11，普通文字改为“签到奖励”，保存退出，重新载入后从同一原图打开原节点，修改保留，采用仍需单独操作。另核对重复生成、移除后按原位置与版次恢复、撤销及重做。
- 工单 01 的三项批量导出基线断言已复核。按 [图版工作流的可见像素装配约定](../../project-canvas-navigation/spec.md) 核对原审核摘要与具体装配版本。带透明边的 160 × 96 样例导出 144 × 80，全幅样例与原文件字节一致。两件同名素材使用不同像素，分别核对重开、交付重试和选择范围。单独运行 `canvas-batch-export.test.js` 全部 6 项通过。
- 验收使用临时工程、受控返回、隔离浏览器和插件本地调用。真实 Codex 派发与图片生成属于规格单列验收。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-concurrency=1 --test-name-pattern='组件观察在确认前|工程页逐件冻结|宽窄窗口从图版核对|画布冻结的制作确认|原账本的未知|原 skill 的失败候选|合格组件按有效像素|工程画布成组冻结|一件明确未调用|独立后继从solid|制作面板可审阅独立预算|solid合格透明提前交付|再次生成已删除|明确生成分层还原|节点删除已编组图片|重开批次后按所选|上一交付在单页|已有页面的组件批次' test/editor/canvas-component-observations.test.js test/editor/canvas-component-production.test.js test/editor/batch-workbench-component-assets.test.js test/editor/component-production-workflow.test.js test/editor/component-fallback-successor.test.js test/editor/image-version-adoption.test.js test/editor/image-version-restoration.test.js test/editor/canvas-batch-export.test.js
node --test --test-concurrency=1 --test-name-pattern='图版从组件观察生成还原稿' test/editor/image-version-restoration.test.js
node --test --test-concurrency=1 test/editor/canvas-batch-export.test.js
```
