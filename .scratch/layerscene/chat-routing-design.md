# 聊天归属规则与实施索引

Status: ready-for-agent

## 权威入口

- [产品规格：聊天归属与阶段路由](spec.md#聊天归属与阶段路由)：项目选择、角色分工、界面身份、按需创建、阶段交接与恢复规则。
- [领域术语](../../CONTEXT.md)：LayerScene工程、Codex项目、项目规划聊天、界面编辑聊天及界面版本。
- [领域决策](../../docs/adr/0003-project-and-interface-conversations.md)：采用工程规划与长期界面编辑分工的依据。
- [实施依赖](README.md)：30 → 31 → 32 → 33，尚未实施，运行状态见implementation.md。

## 当前实现与宿主能力

截至2026-11-02，运行产品仍通过启动配置选择服务级单一聊天，五类请求桥接共用该绑定。工程与页面尚未独立路由。当前queue适配器提供向已有聊天排队，尚未实现网页中的项目选择、聊天创建及持久归属。依据：src/editor/start.js、src/editor/server.js、src/bridge/server.js、src/bridge/queue-transport.js。

宿主工具create_thread的契约可在已有项目的local工作位置创建用户可见聊天，初始消息会异步启动工作；list_projects列出可选项目，move_thread_to_project提供现有聊天项目归属调整。工具暴露不代表网页服务能直接调用，受控适配与真实宿主链路由任务31及33验证。当前已核对工具没有自动建立Codex项目的产品通道，首次设置使用已有项目或用户先建立后刷新。

创建未知、创建成功而绑定未落盘、关联错误项目、重启恢复和旧请求回写是关键验证边界；详细独立预期见任务票，不用排队回执或工具存在代替完成证据。新增目标聊天的必要工具及素材访问须核对就绪，本组验收图片调用上限0，图片质量沿用有效原证据。

官方资料：[线程生命周期](https://learn.chatgpt.com/docs/app-server)、[subagent职责](https://learn.chatgpt.com/docs/agent-configuration/subagents)。

## 组件skill对照依据

black-white-pair-ui-assets的父任务承担跨图识别、系列去重、范围确认及协调；图片级协调者在一张源图内部推进多个组件。LayerScene的规划与界面编辑层借鉴此职责关系，长期聊天的保留及界面版本延续由产品规格定义。

alpha每次要求全新fork_turns="none"执行者，一次调用保全结果后结束；原协调者继续掌握预算和账本。审核是职责，不要求建立独立长期聊天。图片、组件、阶段数量均不直接等同长期聊天数量。

来源：black-white-pair-ui-assets/references/subagent-isolation.md:17–37、42–51、67；references/compact-execution.md:13–15、77；references/production-quality.md:9。
