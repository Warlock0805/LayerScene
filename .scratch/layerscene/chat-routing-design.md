# 聊天归属规则与实施索引

Status: ready-for-agent

Resolution: completed

## 权威入口

- [产品规格：聊天归属与阶段路由](spec.md#聊天归属与阶段路由)：项目选择、角色分工、界面身份、按需创建、阶段交接与恢复规则。
- [领域术语](../../CONTEXT.md)：LayerScene工程、Codex项目、项目规划聊天、界面编辑聊天及界面版本。
- [领域决策](../../docs/adr/0003-project-and-interface-conversations.md)：采用工程规划与长期界面编辑分工的依据。
- [实施依赖](README.md)：30 → 31 → 32 → 33；实现与真实运行状态分别见[实施状态](implementation.md)及[验收矩阵](evidence/33-chat-routing-product-validation.md)。

## 当前实现与宿主能力

截至2026-11-02，完整编辑器已按工程保存Codex项目并按规划/持续界面编辑角色路由五类请求。项目选择、单次持久创建许可、绑定核对、接续与阶段交接已经实现；动态路由通过控制聊天处理真实宿主管理操作。显式传入静态threadId的独立桥仍保留单聊天兼容。接口见[宿主路由接口](evidence/31-host-routing-interface.md)，工作台见[阶段交接证据](evidence/32-conversation-workbench.md)。

宿主工具create_thread的契约可在已有项目的local工作位置创建用户可见聊天，初始消息会异步启动工作；list_projects列出可选项目，move_thread_to_project提供现有聊天项目归属调整。工具暴露不代表网页服务能直接调用，受控适配与真实宿主链路由任务31及33验证。当前已核对工具没有自动建立Codex项目的产品通道，首次设置使用已有项目或用户先建立后刷新。

创建未知、创建成功而绑定未落盘、关联错误项目、重启恢复和旧请求回写已有公共边界确定性覆盖。固定4325完成A/B同项目local下5个真实聊天、分析与编辑认证回写、同界面版本复用、B规划往返、候选采用恢复及重开；30–33已关闭，完整边界见[验收矩阵](evidence/33-chat-routing-product-validation.md)。新聊天实际资料读取、看图及认证回写成功，本组图片调用0，图片质量沿用有效原证据；故障、改名兼容及接续额外宿主环境覆盖为非阻断后续。

官方资料：[线程生命周期](https://learn.chatgpt.com/docs/app-server)、[subagent职责](https://learn.chatgpt.com/docs/agent-configuration/subagents)。

## 组件skill对照依据

black-white-pair-ui-assets的父任务承担跨图识别、系列去重、范围确认及协调；图片级协调者在一张源图内部推进多个组件。LayerScene的规划与界面编辑层借鉴此职责关系，长期聊天的保留及界面版本延续由产品规格定义。

alpha每次要求全新fork_turns="none"执行者，一次调用保全结果后结束；原协调者继续掌握预算和账本。审核是职责，不要求建立独立长期聊天。图片、组件、阶段数量均不直接等同长期聊天数量。

来源：black-white-pair-ui-assets/references/subagent-isolation.md:17–37、42–51、67；references/compact-execution.md:13–15、77；references/production-quality.md:9。
