# 独立透明续作审阅面板的状态与异步归属

## 范围与基线

修复分支：`codex/intermediate-review-ui-fix`；独立工作树：`.scratch/worktrees/upc-intermediate-review-ui-fix`。
实施基线：`6443f8c9a974007eaa7e1bed6c07161796ce124a`；交付前同步集成 `934756d92da376555454f6348f8b96c237d681d5`。

依据：[正式规格](../spec.md#已审合格solid的独立透明续作)、[任务07](../issues/07-isolated-alpha-fallback.md)、[冻结提案](../samples/alpha-intermediate/proposal.md)及[用户批准](../samples/alpha-intermediate/approval.json)。本切片只修改 `public/editor/component-generation.js`、新增独立 UI 测试及本证据。

## 最终行为

- 同一工程、页面、界面版本、清单和面板会话内，审阅方案、停止条件及尚待提交的批准依据沿普通 snapshot、依赖就绪后的重绘和刷新保留。渲染从当前审阅状态重建可达 DOM。
- 已保存且属于当前前驱、工程、页面、组件和清单的 `intermediateProposals` 可直接呈现，继续使用原 `proposalId` 与 `digest`。打开、返回制作记录及再次审阅均不自动批准；已有方案不重复申请。
- proposal、approve 与 start 等待期间禁用对应操作。批准失败保留同一方案与依据；开始失败后沿同一批准继续，避免重复批准。
- 切换工程、页面、界面版本、清单或面板会话后，迟到响应须通过当前归属核对才能更新视图或工程。已有其他批准或已登记续作时，旧回调不继续提交制作。
- 服务端批准与材料核验继续通过既有公开接口执行；此次修改未改变后台契约、冻结工作流或图片许可。

## TDD 与受控检查

已确认 seam 为真实 `initComponentGeneration` 的 DOM 入口、`observe/open/refresh` 及公开 API 边界。测试执行真实面板、页面归属和 disclosure 模块，以可控 Promise 模拟服务响应；DOM 查询从当前根节点遍历，不使用保留已脱离节点的全局元素索引。

RED → GREEN 记录：

1. 首个测试在 proposal Promise 未完成时替换同工程 snapshot 并重绘。原实现失败：当前 DOM 缺少 `intermediate-review-ended-alpha`。修复后方案摘要、停止条件、批准依据及原 proposalId 通过。
2. 冷打开已有方案并批准后，测试返回含已登记新 task 的工程。初版状态守卫遗漏成功后的最终重绘，测试明确失败；修复后已登记续作和成功提示均可达。
3. 界面版本切换后再切回，测试让原 proposal 成功迟到。缺少版本归属失效时测试失败；加入版本与清单作用域后通过。

最终运行：

```text
node --test test/editor/component-alpha-intermediate-ui.test.js
16 tests, 16 pass, 0 fail，约120ms
```

覆盖：延迟提案与 snapshot 重绘、刷新与输入保留、已有方案冷打开、显式批准成功、待处理按钮互斥、批准失败后重试、开始失败后原批准继续、返回制作记录和画布、页面/工程/画布/重开后的成功及失败迟到响应、界面版本替换、外部另批准、start 迟到成功保护新工程。

相关旧面板定向回归：

```text
node --test --test-name-pattern='^制作面板可审阅独立预算|^面板在后继准备保存失败' test/editor/component-fallback-successor.test.js
```

“制作面板可审阅独立预算、反馈批准失败、创建后继并返回画布”通过，约10.23秒。“面板在后继准备保存失败冷重开后可补存同批准并投递一次，已登记与unknown只核对原请求”首次遇到随机临时端口被 Node fetch 判定为 `bad port`；单独重跑该用例通过，约12.09秒。默认沙箱首次因临时 localhost 连接 `EACCES` 未能执行；随后通过平台批准在测试范围运行，仅使用测试的 `listen(0)` 服务。

最终作用域观察修复后，上述两项共同复核 **2/2通过**，分别约11.76秒与10.65秒，总约22.59秒。最终独立 UI 检查16/16通过，约117.96ms；同步集成仅引入已有验收证据与执行辅助文件，产品源码及这些测试输入保持。

`git diff --check` 通过。既有约530秒的整组 APP 检查和此前完整编辑器受控检查沿原证据保留，本次只运行受影响面板的独立检查与上述定向回归。

## 交付边界

本切片未启动或更新产品服务，未访问真实工程、私有信封或真实图片工具，未启动独立 Codex 环境。真实浏览器修复验收由主代理在同一产品地址保存核对、升级并恢复原已保存方案后执行；本记录的通过结果属于受控软件检查，不代表真实透明素材已取得，也不关闭任务07与06尚待完成的验收项。
