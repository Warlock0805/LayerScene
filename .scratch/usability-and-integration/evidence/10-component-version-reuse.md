# 单实例修订与指定范围版本复用

## 行为与入口

画布选择文字或图片后进入组件制作工作区。普通文字与布局修改、图片内容修订均路由到本工程组件制作聊天。图片修订独立审阅当前实例、原素材版本、修改要求、透明优先路线、本次调用上限及停止条件；请求的本件额度须与独立批准一致。

缺少组件职责聊天时，持久草稿展示具体实例、原版本和预算，明确“准备聊天并开始”后续交原任务。同一草稿、重复准备与原回写只关联一份业务请求。草稿恢复回到原实例、修改方式、要求、预算和停止条件。普通文字及布局修改的图片调用上限为 0。

候选比较、采用、历史版本恢复、显式同步继续使用现有候选和版本模块。采用只改变选中实例的具体绑定，保留布局、文字、其他实例及历史素材。同步先列出影响范围，全部默认不勾选，仅应用确认项；变化目标反馈包含页面、实例与图层位置。

在途范围准备返回时重新核对选择会话与当前要求。用户切换实例、离开后返回或修改意见后，旧审阅不显示为当前有效范围。采用和恢复继续核对持久目标版本；迟到成果保留为原实例候选，保护较新编辑。

## 验证

测试边界沿用规格中已确认的公开边界：编辑器操作 → 认证 HTTP → 工程应用服务 → 可观察工程状态。测试实际执行全部编辑器脚本、临时工程保存重开和原组件工作流本地事务；DOM、宿主投递及图片返回为受控边界。自动测试使用独立临时目录和 `listen(0)`，不启动产品服务。

合入集成基线 `0faac6a` 后，在 `7249929` 上运行以下 9 组测试，共 72/72 通过：

```powershell
node --test --test-concurrency=2 test/editor/component-revision-workspace.test.js test/editor/component-version-reuse-workflow.test.js test/editor/version-sync.test.js test/editor/instance-candidates.test.js test/editor/role-routing.test.js test/editor/pending-drafts.test.js test/editor/design-conversation-start.test.js test/editor/component-analysis-workflow.test.js test/editor/component-production-workflow.test.js
```

局部修订预算不一致、范围迟到进入新选择、首次单件修订准备入口及预算摘要、同步变化目标名称等用例均观察过预期失败，再以最小修改通过。候选、采用、恢复与同步的既有范围隔离、未知、保存失败重试和重开检查继续通过。

组件生成核心 `test/editor/component-generation.test.js` 的 62 项在本次单件预算约束修改后全部通过，覆盖独立批准、原实例版本归属、额度、单件审核、solid→alpha 隔离、未知恢复、原回写及迟到保护。该核心文件在后续集成合并中保持相同实现；集成后的准备、路由、候选、同步与自动装配由上述 72 项复核。

6 份受影响生产 JavaScript 语法检查和 `git -c core.whitespace=cr-at-eol diff --check` 通过。工程已有混合换行，差异检查按 CRLF 行尾处理。

## 集成验收

本次真实图片调用新增为 0。真实宿主完整回路、组件候选的实际图片质量、固定产品地址 `http://127.0.0.1:4325/` 的交互及跨页面范围同步由主代理统一验收。自动化结果不代替真实宿主或图片质量证据，任务验收项保持待核对。
