# 20项任务实施约定

集成分支：`codex/open-tasks-integration-20261110`；原始发布基线：`1c15370e727f01ad49293ada5c40b8175c164d61`。

先读各自工作树的 `AGENTS.md`、`docs/agents/issue-tracker.md`、`docs/agents/triage-labels.md`、`docs/agents/domain.md`、`CONTEXT.md`、`docs/adr/0008-current-chat-coordination.md`，再读分配的独立票、同目录spec.md、requirements-map.md、ticket-plan.md、票引用证据，以及根仓库 `.scratch/spec-ticket-revision/review-plan.md`。

应用 `C:/Users/Administrator/.codex/skills/tdd/SKILL.md`，同时阅读其tests.md及mocking.md。已确认高层测试边界见发布方案“测试与切片约定”，无需重复询问。已有实现先查适用证据；具体缺陷先红后绿逐片补修；纯文档或证据复核不凑测试、不重构。

你不是唯一执行者。其他执行者也在修改代码，不回滚或覆盖他人修改。只在分配的独立工作树工作，确认它基于集成分支；基线异常时先保全成果并通知root，禁止强制重置。职责所有权由分配消息给出；共享文件如server.js、app.js、index.html仅改本票直接需要的局部，尽早报告冲突范围。

产品服务由root统一维护，唯一产品地址 `http://127.0.0.1:4325/`；不另起产品端口，不重启产品、不打开新产品验收地址。自动测试使用临时目录、listen(0)，不打开浏览器。需要root浏览器检查时提交确切操作和预期。

仅授权范围内软件开发、测试、本地中文提交和文档。禁止新增聊天、外部消息、插件安装、图片调用及独立Codex环境；禁止重置沙箱账户。已有真实证据按样本及版本复用，受控证据不能证明真实宿主或视觉质量。未知只核对同一原请求，保留批准、预算、暂停、停止、失败、审核及人工编辑。

每票追加本次验收证据，位置为该规格 `evidence/20261110-<票ID>-acceptance.md`，逐项列已证/待root验证/真实限制；检查全部适用条件后才可勾选验收和添加 `**Resolution:** completed`。历史115完成票及3被替代票不改，原评论完整保留。若真实前提不足，完成所有独立可做的软件与零图片验证后，明确给出剩余对象及最小授权，不降低验收标准。

只提交本人相关文件，中文说明，不跳过hooks。交付前合并最新集成分支到自己的分支，必要定向复验后提交；若root正在合并须等待其通知。最后报告分支、提交、变更文件、验证命令及结果、完成条件/真实限制；root会安排专用合并subagent整合。不得自行合入root、清理任何工作树或更改总索引。
