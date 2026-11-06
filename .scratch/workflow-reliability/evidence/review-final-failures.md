# 首轮完整回归归因与正式范围定向验证

## 原始完整回归

固定版本 `cf5c90fa9c4089919b94cde4d1d16532f9511a2a`，命令 `node --test`，退出状态 1，耗时 806696.2953 ms：1055 项，926 通过、128 失败、1 取消、0 跳过。原始记录为 [final-regression.log](final-regression.log)，时间与命令为 [final-regression-run.json](final-regression-run.json)。原日志 SHA256：`BB539C5CE34774AE1A757759D8369C21518527367070A9707D0810144D620644`。

日志有 128 条带位置的详细异常：127 条失败与 1 条取消。另有 1 条父测试聚合失败（`五列权威清单随当前页交付，艺术字来自已批准归属，未关联普通文字准确报告`，其嵌套用例异常另有详细记录），故报告总数为 128 失败与 1 取消。下表按详细异常的首个实际失败点归因；父测试不重复计入。

| 根因 | 文件及详细异常数 | 合计 | 对应修复 |
| --- | --- | ---: | --- |
| 共享正式风格夹具的原装配确认缺少结构化范围审阅 | batch-local-qualified 4；continuous-reuse 18；page-export 3；portable-project 3；restyle-workflow 7；routed-request-compatibility 1；style-pages 20；style-shared-list-editing 7；unified-style-creation 11 | 74 | `6a85097` 补原确认审阅；后续入口继续验证正式审阅传递 |
| 文件内独立正式风格夹具同样缺少范围审阅 | style-versions 12；suite-plan 12 | 24 | `f81e181` 补原确认审阅 |
| 独立批次输入缺少范围审阅，或入口链路的原请求集合断言未包含已有页级收尾 | batch-readiness 1；component-generation 1；component-production-workflow 10；continuous-creation 6；page-closeout 1；page-export-review 3；page-export 嵌套 1；pages-reuse 2；scene-redesign 1；task-recovery 1 | 27 | `6a85097`、`e7d74d3`、`f81e181` 明确原范围；子集保持 partial，不能审核完成；重复进入核对原请求集合和唯一组件请求 |
| 选用视觉稿前未提交独立视觉审阅 | workflow-workspace 1 | 1 | `f81e181` 在原 UI 审阅步骤提交确定性保留审阅 |
| Windows 临时目录清理发生 EBUSY | chinese-commits 1 | 1 | `f81e181` 仅该测试临时目录清理使用 maxRetries 5、retryDelay 50 ms，原配置与钩子断言保持 |
| 测试达到原 5000 ms 时限而取消 | continuous-workbench 1 | 1 | 原输入独立复测通过；`f81e181` 将测试时限与原页面 waitFor 的 15000 ms 边界对齐，迟到状态保护断言保持 |
| 合计 | 127 条失败、1 条取消 | 128 | 父测试聚合失败另计入完整报告的 fail 128 |

上述文件名位于 `test/editor/`，`chinese-commits` 位于 `test/chinese-commits.test.mjs`。共享夹具的首个异常会遮蔽后续入口行为，因此修复后继续运行实际消费者，而非仅以夹具创建通过作为完成证据。

## 生产路径与状态投影

`f81e181fd99b740b2e69777a315a7ad86b6b2cea` 修复 `style-pages.create` 对 `productionReview` 的传递与冻结：按照原确认清单的真实选择生成范围、保持原文字依赖，新批次必须提交审阅。相同请求复用原批次，范围或保留规则变化拒绝复用；确实已存在的历史记录继续按原记录恢复。测试覆盖缺审阅拒绝、同范围重放、范围变化拒绝以及真实页面制作链路。

同版本修复当前页阶段投影：读取保留当前原图、清单、页面版本和已应用方案过滤的原批次，再根据实际审核状态显示“待整屏审核”“布局需调整”或“画布可编辑”。部分范围、失效审核快照与已改变的页或清单不能沿用完成状态。零调用全复用批次无需新增 production 审批列表也可显示自己的当前审核阶段；实际编辑器模块验证 pending → revise → 保存重开 → pass，并验证人工编辑及清单替换使旧完成状态失效。

产品范围审阅门禁、服务端历史识别、执行身份核验、原批准、目标版本、预算与人工编辑保护保持。页级首放及其他协议修复见 [review-fixture-migration.md](review-fixture-migration.md)、[review-fixes.md](review-fixes.md)、[callback-host.md](callback-host.md) 与 [workflow-fingerprint.md](workflow-fingerprint.md)。

## 定向验证

下列最终运行均退出 0，fail/cancelled/skipped 均为 0。`--test-force-exit` 用于关闭测试执行器，不改变断言与业务门禁。全部运行使用独立临时测试端口及确定性夹具。

| 命令 | 结果与耗时 | 原始记录 |
| --- | --- | --- |
| `node --test --test-force-exit test/chinese-commits.test.mjs test/editor/style-versions.test.js test/editor/suite-plan.test.js` | 27/27，12338.7739 ms | [夹具与钩子](review-final-fixtures.log) |
| `node --test --test-force-exit test/editor/style-pages.test.js test/editor/restyle-workflow.test.js test/editor/style-shared-list-editing.test.js test/editor/unified-style-creation.test.js test/editor/page-export-review.test.js` | 53/53，22706.8618 ms | [正式风格消费者](review-final-style.log) |
| `node --test --test-force-exit test/editor/component-production-workflow.test.js` | 11/11，29341.2359 ms | [原组件制作](review-final-production.log) |
| `node --test --test-force-exit --test-name-pattern="零调用复用的当前完整装配在导航显示\|选用整屏视觉稿只保存\|制作后的状态读取迟到" test/editor/continuous-reuse.test.js test/editor/workflow-workspace.test.js test/editor/continuous-workbench.test.js` | 3/3，2235.453 ms | [导航与独立审阅](review-final-navigation.log) |
| `node --test --test-force-exit --test-name-pattern="导出核对组件当前合格来源\|装配背景经公开入口\|迁移副本导出通过本地合格档案\|迁移副本脱离原目录\|迁移装配的本地视觉依据\|原目录不可访问时认证HTTP\|旧规划、整套和组件认证" test/editor/page-export.test.js test/editor/portable-project.test.js test/editor/routed-request-compatibility.test.js` | 7/7，2204.9443 ms | [导出与迁移消费者](review-final-shared.log) |
| `node --test --test-force-exit --test-name-pattern="选用整屏视觉稿只保存\|制作后的状态读取迟到\|新分层版本经逐件\|新页面清单用显式零调用\|混合复用与新增清单\|五列权威清单随当前页" test/editor/workflow-workspace.test.js test/editor/continuous-workbench.test.js test/editor/scene-redesign.test.js test/editor/pages-reuse.test.js test/editor/page-export.test.js` | 7/7，2413.0781 ms | [独立范围与嵌套导出](review-final-specific.log) |

前三行中正式风格消费者与组件制作运行于 `f81e181` 提交前，运行中的相关源码与测试内容与该提交相同（随后仅恢复文件既有换行形式并提交）；独立范围与嵌套导出运行于该提交前、导航投影变更前，其涉及的业务输入与断言与该提交相同。其余最终运行直接使用固定版本 `f81e181`。合入 `08a1692` 的新增内容为主代理真实验收记录，未改变这些源码或测试。

原 5000 ms 取消用例另以原时限独立复测：`node --test --test-force-exit --test-name-pattern="制作后的状态读取迟到" test/editor/continuous-workbench.test.js`，1/1，退出 0，2081.9351 ms，见 [原时限独立复测](review-cancel-isolated.log)。该结果不替代原完整回归中的取消记录，也不足以断言系统并发就是原取消的确定根因。

此前必要批量、连续制作、页级收尾、协调恢复、统一入口与公开队列验证的命令、快照及结果见 [review-fixture-migration.md](review-fixture-migration.md)。本次没有再运行完整套件；最终完整回归由主代理在合入固定版本后独立记录。
