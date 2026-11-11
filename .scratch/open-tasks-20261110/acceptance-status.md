# 20项任务验收状态

集成分支 `codex/open-tasks-integration-20261110`。当前编辑器源码 `2e3e46a0`，已同步的叠境面板源码 `f3474bcf`。运行记录见[当前环境](current-run.md)。

本范围9项完成、11项开放；全库138票为124 completed、3 wontfix、11开放。原115张完成票与3张被替代票的结论保持，逐票复算见[ticket-resolution-audit.json](ticket-resolution-audit.json)。

| 任务 | 验收结论 | 当前证据与剩余条件 |
| --- | --- | --- |
| [P02](../portable-codex-connection/issues/02-local-client-connection-projects.md) | completed | 已验客户端入口、本地编辑、失败提示及返回。 |
| [P04](../portable-codex-connection/issues/04-management-timeout-reconciliation.md) | completed | 已验原管理操作核对、超时恢复、停止及重新连接。 |
| [P05](../portable-codex-connection/issues/05-change-engine-codex-project.md) | completed | 真实候选Codex项目更换已确认保存，原工程内容与历史保持。 |
| [P06](../portable-codex-connection/issues/06-work-chat-availability-continuation.md) | completed | 时效补修受控成功/失败与固定地址过期阻塞、原操作准备及返回通过；额外批准的同原操作真实续期已核验保存，见单文字现场记录。 |
| [P07](../portable-codex-connection/issues/07-persistent-pending-drafts.md) | completed | 已验真实双标签草稿继续、取消、刷新及不自动提交。 |
| [P09](../portable-codex-connection/issues/09-scoped-artifacts-access.md) | completed | 两职责真实跨目录限定访问、预检及返回输入保持通过；图片生成仅工具目录证据。 |
| [P12](../portable-codex-connection/issues/12-independent-use-validation-docs.md) | 开放 | 清洁配置、真实项目更换、同绑定续期及后继只读诊断已验。同草稿开始一次并登记原意图，接手复核仍为 `unknown`，未找到对应交付。提交反馈已修复并复审，真实文字闭环待验。 |
| [P13](../portable-codex-connection/issues/13-project-binding-onboarding.md) | completed | 独立副本重新引导、稍后返回及真实主聊天双职责保存通过。 |
| [U02](../usability-and-integration/issues/02-codex-entry-probe.md) | 开放 | 真实侧栏刷新、目标和职责核对通过，原单文字回流已采用保存。当前真实工具查询仍为已完成、已采用。返回入口补修通过39项相关回归并同步现有0.1.2，更新后真实面板导航和面板提交待验。 |
| [U05](../usability-and-integration/issues/05-canvas-natural-language-creation.md) | 开放 | 固定地址入口、输入审阅及返回重开已补证。获批样本资料已核验，唯一原请求已领取，平台审批拒绝登记执行权，原请求为 `unknown`，真实图片和视觉质量待验。 |
| [U06](../usability-and-integration/issues/06-representative-page-batch.md) | 开放 | 等待U05整票完成，再启动全新实施者。 |
| [U07](../usability-and-integration/issues/07-component-production-assembly.md) | completed | 当前完整七层奖励样本及产物复核满足本票适用条件，原手工补层历史保持。 |
| [U09](../usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 开放 | 调度与工作流区间重叠已验，U05与U15原请求同时等待。原生图片工具同时调用待验。 |
| [U10](../usability-and-integration/issues/10-component-version-reuse.md) | 开放 | 单实例源图与宿主预检补修已合入并复验，固定地址已准备只含C02的同范围提案。新候选、质量及跨实例同步待验。 |
| [U13](../usability-and-integration/issues/13-integrated-experience-acceptance.md) | 开放 | 等待U06/U07/U09/U10/U14/U15/U16整票完成。 |
| [U14](../usability-and-integration/issues/14-layout-adjustment.md) | 开放 | 按钮整体右移50px的输入、审阅与返回已核对，宿主已读取获批源图，实际提交等待业务主聊天确认及有效连接。 |
| [U15](../usability-and-integration/issues/15-text-visual-creation.md) | 开放 | 512×512无原图样本就绪，唯一原请求已领取，平台审批拒绝登记执行权，原请求为 `unknown`，真实创作及质量待验。 |
| [U16](../usability-and-integration/issues/16-full-image-detail-edit.md) | 开放 | 源图和风格资料范围已补修并复验，固定地址已重新保存原版本与原圈选的一次预算，预检只列一张获批图。实际局部结果、质量及采用待验。 |
| [W07](../workflow-reliability/issues/07-plugin-entry-comparison.md) | 开放 | 等待U02；用户明确保留开放，后续需插件完整同任务承载与收益比较能力。 |
| [W08](../workflow-reliability/issues/08-implementation-acceptance-docs.md) | completed | 当前适用产品文档及证据索引交付完成；现场新结果持续同步。 |

[合并与定向验证](merge-validation.md)、[双轴审查](review.md)、[真实浏览器现场](browser-acceptance.md)、[授权与调用账本](zero-image-authorization.json)分别记录适用范围。旧源码84ebed1a完整回归1461/1461通过；a5dd源码完整回归1468/1468通过；后续插件补修14项、时效补修139项及合并增量14项单列，额外批准的原身份续期已保存，唯一文字请求已回流采用并冷重开；[真实链](zero-text-01.real-chain.md)分别记录MCP工具、宿主与浏览器事实，实际插件面板待验。图片调用0。

插件验收见[当前状态审查](candidate-state-review.md)和[面板对比验证](../usability-and-integration/evidence/20261111-U02-panel-contrast.md)。P12后继项目更换已保存，同绑定续期与只读诊断通过。原文字草稿已点击开始一次并登记原请求，结果仍为 `unknown`，后续只核对同一原请求。见[真实宿主与浏览器记录](p12-existing-binding-recovery-live.md)及[提交反馈复验](p12-draft-dispatch-review.md)。

[固定地址五路线点验](canvas-local-browser.md)记录本地入口、审阅、返回和浏览器重开。原主聊天续期已保存，真实资料核验、原请求及平台审批情况见[图片验收记录](image-validation-live.md)。
