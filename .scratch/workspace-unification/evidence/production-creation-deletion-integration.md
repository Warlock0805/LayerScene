# 组件制作、批量创作与删除恢复联合验证

## 集成提交

2026-11-04 在 `codex/workspace-unification` 顺序合入以下固定交付：

| 任务 | 来源提交 | 合并提交 |
| --- | --- | --- |
| 15 单项与批量删除恢复 | `4edddf9ebb3b22030b0222f3b44d6ab6f2f65b4b` | `0544022c309dd249ab0e0a17931e38eee5c765a4` |
| 06 组件制作、复用与装配 | `f58fab4f72dd50897c36e2d8ae38d1ab308f2544` | `000fee45f224e79b017bc45e95f311939240bcf7` |
| 12 批量尺寸来源与返回焦点 | `b6fb3b7f20cd3bd861bb38b80426b64bc55395e7` | `bcf4d7f0e20306b73e79658a0a123df33c84ff8b` |

能力文档保留删除恢复、组件制作接口和批量 `dimensionPolicy` 约定。共享 `app.js` 的制作状态通知与批量设置回调同时生效；批量视觉和连续制作测试夹具保留等待在途操作与保存完成的收尾规则。

## 最终联合验证

在最终合并提交 `bcf4d7f` 使用真实编辑器模块、真实临时 HTTP 服务和临时工程，外部聊天及图片返回由受控边界提供。

```text
node --test --test-name-pattern='创建工程和页面进入|工作台导航模块由真实服务提供|分析清单只显示制作下一步|组件制作以同一成员预算操作执行|单项组件与页面使用同一范围核对|批次打开及共享与单图设置|共享设置默认沿用|单项与批量使用完整设置|批量总览冻结逐图覆盖' test/editor/workflow-workspace.test.js test/editor/continuous-workbench.test.js test/editor/batch-resource-deletion.test.js test/editor/batch-visual-creation.test.js
tests 9 / pass 9 / fail 0
duration_ms 5495.8572
```

完整日志：[最终联合场景](production-creation-deletion-integration-tests.log)。

- 六功能入口、返回画布和导航键盘焦点保持，查看不提交业务请求。
- 分析清单只指引进入唯一制作入口；同一成员预算明确执行，审核与装配继续承接原记录和布局。
- 单项组件和页面使用同一范围核对，取消保持数据，删除恢复保存。
- 批次首次打开、共享与单图设置应用及取消返回均聚焦可见返回动作；标签关联保持。
- 默认按各导入原图尺寸准备输入，指定统一尺寸、单图覆盖和切回原尺寸分别生效，设置编辑不批准或派发。
- 单项及批量完整设置、尺寸细节和预算等价；冻结成员与逐项额度保持，后续改动不接管原范围。

实际 HTTP 静态交付补查 `batch-resource-deletion.js`、`component-generation.js`、`reference-planning.js`、`scene-assembly.js`、`visual-drafts.js`、`batch-visual-creation.js`、`page-state.js` 和 `app.js`，响应状态、JavaScript 类型及内容与源文件均一致，8/8 通过。测试服务均使用 `listen(0)`；日志：[静态模块交付](production-creation-deletion-static-routing.log)。

30 个变更 JavaScript 文件语法检查、三个固定交付的祖先关系检查和代码／文档差异检查通过。来源红绿原始日志按实际输出保留。

## 相关证据与产品验收

任务 15 合入后的 105/105 回归及静态交付记录见[删除恢复集成验证](deletion-restoration-integration.md)。06 合入后、12 补充前的五个导航和操作联合场景 5/5 通过，见[制作与删除联合日志](production-deletion-integration-tests.log)。

06 固定源码的 124/124 相关回归、实际工作流 2/2、含 12 基线组合 91/91、含 15 集成组合 65/65，见[组件制作证据](06-component-production-assembly.md)。12 补充的 53/53 与 4/4 验证见[批量创作证据](12-batch-import-creation.md)。这些既有结果与本次最终九项联合检查共同限定本波自动验证范围。

固定 `http://127.0.0.1:4325/` 的实际浏览器布局、焦点、滚动、尺寸选择与完整返回链路继续由主代理验收，各任务完成状态按最终验收维护。
