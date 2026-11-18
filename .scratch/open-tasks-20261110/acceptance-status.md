# 20项任务验收状态

集成分支 `codex/open-tasks-integration-20261110`。新聊天从[2026-11-12 交接](handoff-20261112.md)读取暂停状态、当前源码、固定地址服务和剩余授权。下表记录原 20 项验收。单文字侧栏的真实验收见 U02 条目及[插件安装回执](w07-plugin-install-receipt.json)。

本范围11项完成、9项开放；原138票为126 completed、3 wontfix、9开放。订阅协作11张新票及全库当前状态见[新旧任务状态总览](../subscription-workflow-plan/task-status.md)。原115张完成票与3张被替代票的结论保持，逐票复算见[ticket-resolution-audit.json](ticket-resolution-audit.json)。

| 任务 | 验收结论 | 当前证据与剩余条件 |
| --- | --- | --- |
| [P02](../portable-codex-connection/issues/02-local-client-connection-projects.md) | completed | 已验客户端入口、本地编辑、失败提示及返回。 |
| [P04](../portable-codex-connection/issues/04-management-timeout-reconciliation.md) | completed | 已验原管理操作核对、超时恢复、停止及重新连接。 |
| [P05](../portable-codex-connection/issues/05-change-engine-codex-project.md) | completed | 真实候选Codex项目更换已确认保存，原工程内容与历史保持。 |
| [P06](../portable-codex-connection/issues/06-work-chat-availability-continuation.md) | completed | 时效补修受控成功/失败与固定地址过期阻塞、原操作准备及返回通过；额外批准的同原操作真实续期已核验保存，见单文字现场记录。 |
| [P07](../portable-codex-connection/issues/07-persistent-pending-drafts.md) | completed | 已验真实双标签草稿继续、取消、刷新及不自动提交。 |
| [P09](../portable-codex-connection/issues/09-scoped-artifacts-access.md) | completed | 两职责真实跨目录限定访问、预检及返回输入保持通过；图片生成仅工具目录证据。 |
| [P12](../portable-codex-connection/issues/12-independent-use-validation-docs.md) | 开放 | 清洁配置、真实项目更换、同绑定续期及后继只读诊断已验。旧草稿及原意图为 `unknown`。新反向更换草稿已保存，唯一连接单在取得原生候选回写前到期，真实文字闭环待验。 |
| [P13](../portable-codex-connection/issues/13-project-binding-onboarding.md) | completed | 独立副本重新引导、稍后返回及真实主聊天双职责保存通过。 |
| [U02](../usability-and-integration/issues/02-codex-entry-probe.md) | completed | 真实侧栏完成单次零图片提交、宿主单次领取、侧栏原请求查询、候选回流和完整编辑器同位预览。导航宿主回执与固定地址回退均已核对。受控复验覆盖重复、忙碌和断连。 |
| [U05](../usability-and-integration/issues/05-canvas-natural-language-creation.md) | 开放 | 固定地址入口、输入审阅及返回重开已补证。获批样本资料已核验，唯一原请求已领取，平台审批拒绝登记执行权，原请求为 `unknown`。已获批另建独立页并保存同一截图；待业务主聊天直接确认。 |
| [U06](../usability-and-integration/issues/06-representative-page-batch.md) | 开放 | 等待U05整票完成，再启动全新实施者。 |
| [U07](../usability-and-integration/issues/07-component-production-assembly.md) | completed | 当前完整七层奖励样本及产物复核满足本票适用条件，原手工补层历史保持。 |
| [U09](../usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 开放 | 调度与工作流区间重叠已验，U05与U15原请求同时等待。原生图片工具同时调用待验。 |
| [U10](../usability-and-integration/issues/10-component-version-reuse.md) | 完成 | 唯一图片回流并通过视觉核对，原位比较、采用、恢复及明确跨页同步完成；进程冷重开后范围、布局与素材历史保持。见[图片现场](image-validation-live.md#u10-单实例修订现场)。 |
| [U13](../usability-and-integration/issues/13-integrated-experience-acceptance.md) | 开放 | U07、U10已完成，仍等待U06/U09/U14/U15/U16整票完成。 |
| [U14](../usability-and-integration/issues/14-layout-adjustment.md) | 开放 | 原请求为 `unknown`。独立验收页已冻结原截图及确认按钮与文字整体右移50px的输入。独立一次预算未用，等待业务主聊天直接确认。 |
| [U15](../usability-and-integration/issues/15-text-visual-creation.md) | 开放 | 原请求为 `unknown`。独立512×512文字创作页已保存，无参考图片。独立一次预算未用，等待业务主聊天直接确认。 |
| [U16](../usability-and-integration/issues/16-full-image-detail-edit.md) | 开放 | 原请求和意图仍保留。独立局部修改已合入并通过固定地址新页、重开、返回及原图摘要核对。独立一次预算未用，等待业务主聊天直接确认，图片、质量及采用待验。 |
| [W07](../workflow-reliability/issues/07-plugin-entry-comparison.md) | 开放 | U02 前置已完成。0.1.3 已安装，本地页两件原版复用选择已保存，装配预算为零。插件页原等待已按授权结束；续期通知仅排队，挑战到期未生效，后继分析未开始。正式交付与收益仍待比较。 |
| [W08](../workflow-reliability/issues/08-implementation-acceptance-docs.md) | completed | 当前适用产品文档及证据索引交付完成；现场新结果持续同步。 |

[合并与定向验证](merge-validation.md)、[双轴审查](review.md)、[真实浏览器现场](browser-acceptance.md)、[授权与调用账本](zero-image-authorization.json)分别记录适用范围。旧源码84ebed1a完整回归1461/1461通过；a5dd源码完整回归1468/1468通过。初次文字采用见[原真实链](zero-text-01.real-chain.md)，新侧栏业务闭环见[侧栏入口复核](u02-editor-return-review.md)。五项图片样本实际调用1/5，仅 U10。见[图片账本](image-acceptance-authorization.json)。

插件验收见[当前状态审查](candidate-state-review.md)和[面板对比验证](../usability-and-integration/evidence/20261111-U02-panel-contrast.md)。P12后继项目更换已保存，同绑定续期与只读诊断通过。原文字草稿已点击开始一次并登记原请求，结果仍为 `unknown`，后续只核对同一原请求。见[真实宿主与浏览器记录](p12-existing-binding-recovery-live.md)及[提交反馈复验](p12-draft-dispatch-review.md)。

独立反向验收的授权、输入和原连接单见[P12 反向更换现场](p12-reverse-chain-live.md)。W07 的同任务质量对照见[冻结源](w07-frozen-comparison-source.json)与[比较口径](../workflow-reliability/evidence/07-same-task-comparison.md)。

[固定地址五路线点验](canvas-local-browser.md)记录本地入口、审阅、返回和浏览器重开。[图片验收记录](image-validation-live.md)记录原主聊天的续期、真实资料核验、原请求、平台审批及独立验收准备。

`ee4acd28` 的122文件全量回归1554/1554通过，源码摘要一致。旁聊提交的专项测试和真实旧工程持续核验状态见[交接](handoff-20261112.md#工作区与旁聊成果)。[全量回执](confirmed-integrated-regression-20261111/result.json)
