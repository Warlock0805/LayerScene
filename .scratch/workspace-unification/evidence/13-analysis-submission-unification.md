# 批量分析设置与提交统一验证

基础提交：`93e758bf8e967e663df0abe44e9b8bccd648105a`。工作树：`E:/LayerScene/.scratch/worktrees/unification-13`。本补充保留任务 13 的历史关闭记录；产品浏览器复验由主代理在统一产品地址执行。

## 当前行为

- 批量分析的统一设置和逐图覆盖打开同一个完整 `reference-planning` 模块。当前清单、源图标注、组件卡片、五列表、普通文字、修订与真实清单保存继续使用原实现。
- 批次图项的源步骤显示“保存本图分析设置并返回批次”；统一设置显示相应的统一保存动作。两者只保存设置，分析实际提交统一由 `batch-component-analyze` 对当次明确勾选成员执行。普通单张范围仍通过 `continuous-adopt` 明确开始分析。
- 批次设置完整保留导入原图／明确选用视觉结果、当前图片分析／对照已保存清单与标注补充核验，以及可选补充要求。设置页预览所选批次来源；已有清单与主工作区当前原图保持各自归属。批次总览展示统一来源和分析方式，各图可在同一完整设置中覆盖。
- 补充核验共用 `analysisRecheckInstructions()`。逐图设置要求先保存清单修订，并核对所选来源与清单来源；实际开始时再次检查冻结清单摘要。统一补充核验按每图实际已保存清单冻结，未就绪图独立暂停。一次保存对应一个修订身份，重复开始沿原请求核对。
- 分析设置草稿按工程、页面、批次与成员／统一范围隔离；清单草稿仍共用原工程／页面／清单摘要。迟到保存不切回用户已离开的图项。保存受阻保留输入与原覆盖，不产生分析或制作请求。

## 接口与装配

- `regularPlanningPanel.open({analysisSettings,onSaveAnalysis,onReturn})` 消费批次上下文。`analysisSettings` 包括 `mode`、`intent`、`instructions`、`scopeKey`、`shared` 和来源预览 `sources`；`onSaveAnalysis(settings,stillCurrent)` 保存批次规则并按原页面会话判断是否返回。
- `POST /api/projects/:id/batch-components/analysis-settings` 接收 `{batchId,itemId?,settings}`。省略 `itemId` 保存统一规则，提供时保存该图覆盖；设置为 `{mode,intent,instructions,listDigest?}`。保存只写设置，不创建分析请求或预算批准。
- `POST .../batch-components/analyze` 仍为实际批次分析动作；沿用旧请求字段兼容已有工程和直接调用。生效来源与规则由统一设置和逐图覆盖合成，实际成员按本次 `itemIds` 冻结。旧分析、原批准、在途请求和历史清单继续保留。
- `app.js` 仅透传批次设置／保存回调，并让该上下文使用完整常规分析模块。合并新的普通／风格分析装配时，须保留设置回调优先于实际提交；完整清单的 `componentOrigins`、`pageId`、风格读模型及 `onState` 等其他票变更继续按其实现保留。

## 红绿与验证

已确认边界：真实编辑器界面模块 → 临时 HTTP 工程服务 → 可见状态与工程持久结果；仅外部聊天／图片返回受控，临时服务使用 `listen(0)`。

1. 批次成员源步骤更改要求后原本把实际分析请求从 2 增为 3；红断言 `3 !== 2`。修改后该动作只保存覆盖，回批次仅勾选图 a 再明确开始才增加一个分析；普通单张开始仍正常增加一个原生单张分析请求。
2. 统一规则原本缺少完整分析表单入口；红断言“统一规则打开完整分析表单”。修改后统一与逐图来源覆盖都使用完整表单，保存保持零派发，明确开始后两图分别绑定实际导入来源与选用结果。
3. 补充核验实际冻结已保存清单名称、普通文字和标注；重复开始保持同一请求与零制作批准。
4. 完整设置的跨图草稿隔离、迟到保存以及临时工程 `project.json` 实际保存受阻均通过；原覆盖和当前输入保持，存储恢复后可保存同一设置。
5. 统一补充核验中，有清单图正常继续，无清单图保留独立阻塞原因。

五项专项验证通过。随后运行：

```text
node --test test/editor/batch-component-production.test.js test/editor/continuous-workbench.test.js test/editor/reference-planning.test.js
```

66 项通过，0 失败。日志：[提交边界红证据](13-analysis-submit-red.log)、[完整设置红证据](13-analysis-full-settings-red.log)、[五项专项绿证据](13-analysis-submission-green.log)、[相关回归](13-analysis-related-regression.log)。

本补充未运行产品服务或真实浏览器。实际布局、焦点和批次表单操作由主代理复验。
