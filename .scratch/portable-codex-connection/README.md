# LayerScene 用户连接与独立使用规格

Status: ready-for-agent

[规格正文](spec.md)定义客户端连接与工作聊天分离、安装及能力检查、工程项目更换、聊天失效恢复、有限等待与原操作核对、待提交草稿、运行环境准备、明确资料位置及稳定数据目录。

规格包含 50 条用户故事和 17 组验收场景。验收采用真实编辑器与本地工程服务，外部 Codex／生图返回受控替代；客户端直连接入另有真实只读可行性门槛。

实施状态：部分实施。08、10、11适用验收完成；01为 `needs-info`，真实直连门槛尚未满足，02–07、09及12按依赖等待。12 项任务的标签与完成记录分别维护，没有新增真实聊天或图片调用额度。

集成分支：`codex/portable-codex-connection`。运行依赖、稳定数据位置和安全迁移已在真实模块、临时 HTTP 服务与持久文件中验证，固定产品地址已完成适用界面复验。最近迁移及认证回归87项通过，三项集成边界补修经[规范审查](evidence/review-standards.md)和[规格审查](evidence/review-spec.md)复核闭合。

下一前置条件是取得外部 LayerScene 服务可使用、无需预设工作聊天的受支持项目目录接入证据，具体缺口见[01接口核实](evidence/01-client-interface-feasibility.md)。目前整体规格尚未完成，现有项目刷新仍沿用既有连接流程。

产品基线及既有入口组织见[产品规格](../layerscene/spec.md)与[唯一入口与统一界面规格](../workspace-unification/spec.md)。本目录维护连接与独立使用增量的唯一正文。

## 任务索引

| 编号与任务 | Blocked by | 用户故事 | 验收场景 |
| --- | --- | --- | --- |
| [01 核实客户端直连接口](issues/01-client-interface-feasibility.md) | 无 | 1、8–12、14 | C01、C03、C04 的真实接口门槛 |
| [02 本机连接设置与项目目录](issues/02-local-client-connection-projects.md) | 01 | 1–10、14–17 | C01、C02、C03、C05、C17 |
| [03 统一提交检查与目标路由](issues/03-submission-preflight-routing.md) | 02 | 6–13、18、22、50 | C01、C03、C04、C06、C17 |
| [04 管理操作超时与原结果恢复](issues/04-management-timeout-reconciliation.md) | 03 | 27–30、35、50 | C09、C17 |
| [05 更换工程对应的 Codex 项目](issues/05-change-engine-codex-project.md) | 03 | 18–21、26、33、50 | C06、C07、C17 |
| [06 工作聊天失效检查与接续](issues/06-work-chat-availability-continuation.md) | 03 | 9、22–26、50 | C03、C08、C17 |
| [07 待提交草稿保存与恢复](issues/07-persistent-pending-drafts.md) | 03、05 | 18、31–35、50 | C06、C10、C11、C17 |
| [08 图片与组件运行环境准备](issues/08-image-component-runtime-setup.md) | 无 | 36–40、49、50 | C12、C17 |
| [09 跨项目资料定位与访问检查](issues/09-scoped-artifacts-access.md) | 03 | 11、13、41、42、49、50 | C04、C13、C16、C17 |
| [10 稳定的数据位置与既有目录接入](issues/10-stable-local-data-location.md) | 无 | 10、43、44、47、48 | C01、C14、C16、C17 |
| [11 数据目录迁移与失败恢复](issues/11-data-location-migration-recovery.md) | 10 | 43–48、50 | C14、C15、C16、C17 |
| [12 独立使用全流程验收与文档同步](issues/12-independent-use-validation-docs.md) | 04、06、07、08、09、11 | 1–50 | C01–C17 |

## 执行与验收规则

- 从前置任务已完成的任务开始，当前01等待接入证据，08、10、11已完成；其余任务按依赖推进。任务 01 通过前，依赖真实直连的任务等待。
- 任务 01 以真实只读证据判断接入门槛。若需要新增安装组件、独立环境或授权方式，先确认新增范围；管理连接必须独立于需要长期保留的工作聊天。
- 各业务任务完成对应的界面、服务、持久化及失败恢复闭环，复用现有管理操作、桥接恢复和系统能力测试边界。每票维护自己的验证，不将测试全部留到 12。
- 外部 Codex 与生图返回受控替代；真实客户端接入证据、受控行为验证及未验证副作用能力分别记录，不互相替代。
- 产品界面验收使用统一地址，由主代理维护；自动化测试使用独立临时服务及数据，不操作用户现有素材和工程。
- 本组任务不授予真实聊天创建、生图、删除用户聊天、移动真实数据目录或启动独立 Codex 环境的权限。恢复、迁移和接续保持原请求、批准、预算及历史身份。
- 验收全部通过后，在对应任务增加 `Resolution: completed` 并在 Comments 中记录适用证据；存在阻塞或未满足条件时分别记录，不用分诊标签代替完成结论。
