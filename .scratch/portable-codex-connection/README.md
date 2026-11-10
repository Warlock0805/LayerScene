# LayerScene 用户连接与独立使用

Status: ready-for-agent

本目录保留客户端设置、工程Codex项目更换、聊天失效恢复、有限等待、草稿、跨项目资料访问、运行环境及数据位置的要求。当前主聊天接入由[工程主聊天规格](../unified-project-coordination/spec.md)与[ADR-0008](../../docs/adr/0008-current-chat-coordination.md)定义；日常入口见[当前聊天接入](../../docs/current-session.md)。

## 当前任务

[任务索引](ticket-plan.md)是本目录执行入口；[跨规格适用关系](../spec-ticket-applicability.md)解释每张开放票的处置。01、03、14的旧默认手动绑定、逐界面编辑聊天及批量建聊标记为被替代；08、10、11保留既有完成，其他任务先复核已有实现、适用条件和证据。

[规格正文](spec.md)保留原用户故事和验收编号用于追踪。新默认入口不再等待旧流程验收；数据、真实身份、未知结果、范围与预算保护继续有效。客户端设置和项目更换等独立要求不能仅凭主聊天接入成功视为全部通过。

## 实现与证据

原01–07、09、13、14已有产品实现和受控记录，12已有联合验收及文档证据，见[执行矩阵](evidence/execution-validation-matrix.md)。这些结果证明各自当时的范围，不直接等同于当前所有现场条件通过。

原手动预填和分职责聊天作为兼容路径保留；真实打开、用户选项目并手动发送、可信身份回写及完整现场条件仍按原证据边界记录。[客户端接入研究](evidence/01-native-client-bridge-findings.md)、[身份契约核对](evidence/01-receiver-identity-contract.md)及[最小真实验证计划](evidence/01-real-client-validation-plan.md)保留其历史用途，不再充当新默认入口的实施依赖。

后续原生主聊天接入、选择、自动准备及恢复见[专项验收矩阵](../unified-project-coordination/evidence/06-acceptance-matrix.md)。只逐项复用适用证据，不把新入口通过扩写为旧兼容流程、跨项目或项目更换均已完成。

本目录任务发布和证据复核不授予新增聊天、消息、图片调用、插件安装或独立Codex环境权限；实际现场操作沿明确范围及已有有效授权处理。
