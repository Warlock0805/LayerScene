# 界面聊天与工程角色路由实现

## 公开接口

- `POST /api/projects/:id/conversations/preflight`：只读准备检查，正文为 `{role,pageId?,kind?,imageRead?,imageGeneration?}`。返回 `{ready,checks,binding?,artifacts?,conversationWait?,message?}`。
- `conversationWait` 包含 `projectId/role/pageId/interfaceId?/reason/bindingPath`；reason 为 `project-binding-required`、`role-binding-required` 、`capability-required` 或 `binding-changed`；首次绑定复用 `manual-binding`。
- `POST .../conversations/ensure` 沿用稳定 `operationId/role/pageId`，新创建必须加 `confirmed:true`。已保存绑定可直接复用；未知创建继续保留原创建。用户确认与创建登记先持久化，再投递初始化。
- 管理项目目录读取使用 `GET /api/host/projects?workspaceId=:id`，刷新正文必须有 `workspaceId`。管理投递从当前工程规划聊天优先、有效编辑聊天备选；逐一核验身份、消息投递、回写能力。目录缓存按工程隔离。
- 后续角色回写复用服务侧 `bindingOptions.verifyIdentity({proof,challenge})`，challenge 冻结原操作、摘要、工程、角色、持续界面与预期归属；HTTP正文不能设置验证器。默认缺少验证器时保持未绑定。
- `codex.checkCapabilities({workspaceId,role,interfaceId,binding,requirements,management?})` 是只读受信服务边界，分别返回 identity/messageDelivery/fileAccess/imageRead/imageGeneration/callback 的 status；默认未核实，阻止相关派发。实际聊天可用性由任务06补齐具体元数据证据。
- 资料扩展点 `createHostOperations({checkArtifacts})` 接收 `{id,input,binding}`，返回 `{checks,manifest}`；manifest进入预检 artifacts 与正式 conversation.handoff.artifacts；由任务09实现并接入。

## 已实现行为

默认服务与生产启动统一按工程及角色解析；只有显式 `codex.routing:false` 加显式 `codex.threadId` 的独立受控测试实例提供直连边界。生产启动始终开启工程角色路由，不接受环境变量中的全局聊天作为业务或管理后备。源码中开发聊天固定身份已移除。

桥接业务、单张分析、整套规划、批量分析、批量视觉稿、组件制作、场景制作及装配共用角色预检。规划处理整体视觉稿、分析及整套规划；编辑处理素材制作与局部修改。预检不创建聊天，业务不会隐式调用ensure。纯本地工作沿用本地接口。

真实工作台提供明确创建编辑聊天、关联已有聊天、持续界面归属、只读能力核对及返回画布。工程未绑定统一引向任务01入口。首次业务遇缺口保留原输入，完成准备和收到晚到结果均不重投业务；重新开始再次预检。恢复工程不自动提交旧浏览器等待记录。

## 受控验证

`node --test test/editor/role-routing.test.js test/editor/manual-binding.test.js test/editor/conversation-bindings.test.js test/editor/client-settings.test.js`：40项通过（含03新增10项）。测试运行真实编辑器模块、临时HTTP服务、临时持久工程与公开接口；外部Codex投递和可信身份返回使用同一受控边界。覆盖缺口、零隐式创建、本地编辑、明确单次创建、实际管理和编辑目标、准备成功后另一次开始、能力未知、返回及冷重开、既有持续界面与排他保护、任务01完整回归及任务02客户端连接代次集成。

新增角色路由测试中的能力入口、明确创建入口及未核验管理阻止均先观察失败，再实现并通过。未核验管理测试最初返回200，修正后503且外部投递为零；界面测试最初缺少明确创建与核对按钮，接入后可达。异步能力核对期间编辑绑定变化测试最初会以202向新聊天派发，修正后返回409及binding-changed且投递为零；桥接HTTP保留结构化缺口。图片对象与实际参考输入强制检查图片读取，不能由空能力标志省略。

## 限制与后续集成

当前没有真实客户端身份核验和能力适配证据，生产默认安全阻止。未真实创建聊天、发送消息、生成图片或启动Codex环境；受控验证不替代真实接入。固定产品地址验收由主代理安排，本票未启动产品服务。

旧host-routing与其他独立业务fixture曾依赖全局开发聊天、自动项目目录或绑定后自动业务，须迁移为本工程明确绑定与外部受控能力；不能恢复生产后备来满足旧断言。任务04/05/06/07/09/13/14将按本公开边界分别补齐原操作恢复、更换、可用性、草稿、资料、引导及批量总览。
