# 更换工程Codex项目实现与受控验证

日期：2026-11-05。实现基于01连接单基础，已合入客户端设置及角色预检集成 `a5353e639b1bb784a179482747aea5986cc59f16`，并合入包含工程引导与管理等待保护的 `01051d881c9338c3def89caa0dacbf4025aef0b5`。

## 交付行为

顶部“项目与聊天”提供“更换Codex项目”。首次点击说明本次操作，再次明确点击保存新的 `project-change` 连接单，并通过01的打开边界请求预填。用户在Codex选择目标项目并手动发送；候选项目与规划聊天只取自可信回写。核验候选期间原项目与全部当前角色绑定保持有效。

候选回写后进入 `awaiting-confirmation`。“核对候选与影响”列出原项目、候选真实项目与规划聊天、全部规划及持续界面编辑聊天，以及原在途和未知请求。用户确认对应摘要后才发布新绑定代次；角色或在途记录改变时要求重新核对。新的规划绑定取自候选真实聊天，持续界面身份保留，编辑聊天按需明确准备；完成后返回原功能，用户单独开始业务。

更换原子保存工程绑定代次与 `projectHistory`；旧角色当前绑定进入各自历史，原创建、关联记录另随完整原代次保存在历史快照。新项目当前编辑角色为空。页面、原图字节、组件、素材版本、风格、编辑历史、审核、原请求、原回写认证及原批准预算均沿用原记录。更换不移动聊天或素材。

保存采用 `ProjectService.save(id,{conversationBindings,validate})`。复用既有保存队列，候选克隆写入临时工程文件后，在同一同步窗口核对工程对象、修订、绑定代次、连接代次、独占归属及影响摘要，执行原子替换并仅发布绑定及修订。Windows临时占用沿用原替换重试。写盘期间GET仍显示原绑定；本地并发编辑或身份变化会保全候选并转待保存，原内存绑定保持。01初次绑定也复用此边界。

聊天关联、创建绑定与手动候选发布共用06提供的 `conversationBindingOperation`，避免不同工程在候选落盘期间并发取得同一聊天。客户端连接提供只读同步 `knownGeneration`，仅读取已经加载的本机配置，供最终提交窗口核对，不触发外部检查。

## 服务契约

| 入口 | 行为 |
| --- | --- |
| `POST /api/projects/:id/manual-binding/begin`，`{confirmed:true,kind:"project-change"}` | 准备或复用当前更换连接单；打开、核验与业务分开 |
| `GET /api/projects/:id/manual-binding` | 查询原单、真实候选及原工程状态 |
| `GET /api/projects/:id/manual-binding/preview` | 返回原归属、候选身份、角色、在途记录及 `confirmationDigest` |
| `POST /api/projects/:id/manual-binding/confirm`，`{confirmed:true,orderId,confirmationDigest}` | 重核影响并原子发布；重复确认原已发布单幂等 |
| `POST /api/projects/:id/manual-binding/cancel` | 停止候选，保留原归属与原单；待保存结果按原结果处理 |

项目更换的通用 `retry` 查询原状态，不绕过影响确认发布新项目。保存失败重开后通过原候选的预览和确认仅保存原结果，不重新打开客户端或核验外部身份。过期、旧代次、错误凭据、归属冲突及缺少可信核验均保留原绑定。

## 验证证据

使用已确认的真实编辑器模块、HTTP及独立临时持久工程边界，外部客户端打开、可信接收侧身份和投递由受控边界替代。HTTP使用 `listen(0)`，不启动产品服务。文件延迟替代只控制临时工程的真实文件写入，允许在候选写盘窗口并发执行公开GET、本地文字编辑、连接设置及另一工程关联。

TDD失败证据包括：原入口拒绝更换、真实编辑器缺少入口、候选被另一工程占用后仍发布、候选写盘窗口缺少隔离、客户端身份在写盘期间改变仍发布。对应实现后验证通过。

项目更换、连接、角色与保存相关命令：

```text
node --test test/editor/project-change.test.js test/editor/manual-binding.test.js test/editor/role-routing.test.js test/editor/client-settings.test.js test/editor/conversation-bindings.test.js test/editor/project-service.test.js
```

56项通过。合入工程引导与管理等待保护后，包含 `management-recovery.test.js` 和 `project-onboarding.test.js` 的组合80项通过。追加项目更换停止等待保护并完成界面适配后，以下36项通过，其中项目更换专项14项：

```text
node --test test/editor/project-change.test.js test/editor/management-recovery.test.js test/editor/project-onboarding.test.js
```

覆盖成功、失败提示与返回、取消、真实候选影响确认、原图字节与非空素材版本保留、冷重开、保存失败仅保存同一结果、写盘窗口GET保持原绑定、并发本地编辑保全、跨工程排他、客户端代次变化及首次绑定共用原子发布。

项目更换等待使用04的有限前台等待与代次隔离。停止等待后的迟到打开响应仅更新原候选，不恢复已停止的页面等待；输入、原项目与可返回原界面的能力保留。

跨项目原请求联合链路已验证：原编辑请求派发后转未知；更换预览列出原请求；确认新项目不新增业务；新项目编辑预检要求明确准备；本地继续编辑并保存、冷重开；旧Bearer回写仍接受原聊天、项目与绑定身份，仅保存冲突候选，不能覆盖新编辑；重复提交原请求不重发；明确关联新编辑角色后，用户单独开始的新业务只投递新项目与新绑定。

扩大执行的旧 `codex-editing.test.js` 与 `data-migration.test.js` 中固定聊天及全局管理fixture有13项不适用于03的新路由约束，表现为未绑定工程业务提交409、旧全局管理请求不再成为迁移阻塞。这些测试未在本票修改，已交主代理的fixture回归任务处理；此证据不声明全仓测试通过。

## 实际验证限制

产品默认仍缺可由外部LayerScene服务核验的实际接收聊天身份契约，真实回写保持503安全失败。受控可信回写仅证明状态、归属、持久化、路由与认证边界。

未真实打开Codex、建立聊天、发送消息或生成图片；未启动独立Codex环境或沙箱。固定产品地址 `http://127.0.0.1:4325/` 的实际页面验收由主代理维护，本票自动化不替代该验收。任务05的真实身份和固定地址验收缺口仍保留，不填写完成Resolution。
