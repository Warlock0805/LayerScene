# LayerScene 插件接入能力

核对日期：2026-11-06。

## 官方支持与证据边界

| 能力 | 官方依据 | 适用边界 |
| --- | --- | --- |
| 聊天侧面板与全屏应用 | [Plugin Extensions](https://developers.openai.com/plugins/build/extensions) 提供 Conversation panels 与 Sidebar apps。 | 插件呈现自己的界面；当前 Windows 安装版、账号和本地插件组合需要实测。 |
| 界面提交当前聊天消息 | [MCP Apps UI](https://developers.openai.com/plugins/build/chatgpt-ui) 提供 `ui/message`；[交互指南](https://developers.openai.com/plugins/concepts/ui-guidelines)描述启动聊天回合或调用工具的界面动作。 | 排队、忙碌、切换聊天、去重和处理启动需要实际验证。当前聊天通道不直接证明能够路由到另一角色聊天。 |
| 本机工程操作 | [MCP](https://learn.chatgpt.com/docs/extend/mcp) 支持本地 STDIO 和 Streamable HTTP；[桌面插件](https://developers.openai.com/plugins/deploy/desktop-only)描述本地执行及分发限制。 | 可由本地服务实现受控工程操作，文件访问取决于实际权限与服务校验；插件界面自身不自动取得磁盘权限。个人接入与公开分发分别验证。 |
| 内置图片生成 | [图片生成说明](https://learn.chatgpt.com/docs/image-generation)描述聊天中的生图使用，并将程序化图片 API 作为另一种接入方式。 | 已核对的[插件接口参考](https://developers.openai.com/plugins/reference)未建立插件直接调用宿主 `image_gen` 的公开契约。由聊天模型执行内置生图并回传成果属于待实测方案。 |
| 页面与聊天关系 | [状态管理](https://developers.openai.com/plugins/build/chatgpt-ui#manage-state)区分持久业务数据与界面状态。 | 已核对资料未要求每个业务页面绑定一个长期聊天；角色与页面的关系由产品设计决定。 |

## 方案判断

插件提供宿主侧面板与当前聊天消息通道，可以用于简化一体化创作体验。工程数据、素材版本、授权范围、调用预算及任务恢复仍由 LayerScene 持久管理。是否采用插件取决于操作流程和实际接入收益；[官方插件架构](https://developers.openai.com/plugins/concepts/plugins)允许按需要组合 Skill、MCP 与界面。

## 实测前提

- 当前 Windows 宿主能够显示所需插件面板并访问本地工程工具。
- 明确用户提交对应的工程、页面、角色与任务，验证当前聊天及两类角色交接。
- 区分接收、排队、执行、完成及结果未知，验证重复提交和中断恢复。
- 在明确的样本范围和额度内验证内置生图及成果回传，保护验收输入原件及当次工程。运行起点采用[新工程基线](../../docs/adr/0007-fresh-project-baseline.md)。

本记录提供官方契约依据，不作为安装、聊天发送、图片生成或完整产品链路已经通过的证据。
