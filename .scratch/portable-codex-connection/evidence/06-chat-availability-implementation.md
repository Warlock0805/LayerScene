# 工作聊天可用性与单项接续实施证据

日期：2026-11-05。

## 实施范围

- 保存的工作聊天绑定与当前可用性分别记录。角色卡片显示状态、最后核验时间和核验入口；工程重开及客户端连接代次改变后回到待核对，保留最后一次状态供定位。
- `GET /api/projects/:id/conversations/availability` 查询已保存证据，`POST` 按工程、角色及持续界面核验。浏览器正文不提供可信元数据；生产默认没有可靠适配时返回 `unknown`。
- 可信只读边界为 `codex.verifyAvailability`，或 `codex.checkCapabilities` 的 `identity.metadata`。必须包含当前 `host`、`threadId`、实际 `projectId`、`connectionGeneration`、`checkedAt` 及具体状态。仅 `identity.status=verified` 不能证明聊天可用。核验时间适用期为60秒；每次业务预检仍重新核验。
- 删除、归档、移出项目、不可达和原因不明分别使用 `deleted`、`archived`、`moved`、`unreachable`、`unknown`。异常或超时不推断为删除。
- 统一业务预检返回单项 `availability`。本工程管理准备跳过失效工作聊天，选择已验证且具有管理投递能力的其他当前角色聊天；没有有效聊天时不投递、不登记新建许可，用户可走手动连接。
- 规划聊天的“重新手动连接”先说明影响，再次点击创建 `chat-recovery` 连接单，固定原绑定和原项目，复用可信身份回写及候选原子保存。`manual-binding`、`chat-recovery` 和 `project-change` 分别保留自己的用途和确认边界。
- 关联和接续候选也核验实际可用性。结果及已核验证据先持久保存；落盘失败只重试原结果，旧当前绑定保持。绑定排他校验与发布共用服务级锁，防止跨工程及跨角色并发接管。
- 管理操作冻结客户端连接代次；发布和待保存恢复只读核对当前代次，候选文件写入完成后在原子替换与发布的同一同步窗口再次核对 `knownConnectionGeneration`。创建、关联及接续共用候选保存的 `beforePublish` 保护；代次变化拒绝发布原管理结果。业务请求、批准、预算、审核及历史聊天身份保持原值，准备成功后仍由用户单独开始业务。

## 验证边界与结果

使用真实编辑器模块、临时 HTTP 服务、临时工程与私有持久文件；外部 Codex 的元数据、身份核验和宿主返回为受控替代。

66项组合回归通过：

```text
node --test test/editor/conversation-availability.test.js test/editor/conversation-bindings.test.js test/editor/manual-binding.test.js test/editor/project-change.test.js test/editor/role-routing.test.js test/editor/client-settings.test.js test/editor/management-recovery.test.js
```

连接代次冻结补充后，对实际受影响的可用性、角色路由及管理恢复24项再次验证通过。

发布同步窗口补充了公开HTTP与真实临时工程文件延迟验证，3项通过：异步写入期间查询仍显示原绑定、待保存期间客户端代次改变后冷重开拒绝发布、异步文件写入期间客户端代次改变后提交前拒绝发布。后者在补修前返回200，补修后按预期返回409；内存与冷重开磁盘均保持原绑定，管理投递数量保持。

可核对场景：

1. 已保存绑定先显示待核对；明确删除证据持久保存，服务冷重开保留最后状态并重新核验。
2. 归档、移出项目、不可达及原因不明分别呈现；错误宿主、异常和HTTP自报删除不能成为有效证据。
3. 编辑器显示状态和时间，核对原连接单后仍保留状态；返回画布保留输入。
4. 规划聊天删除而编辑聊天可用时，明确接续经本工程有效编辑聊天准备；重复返回只产生一次管理投递，原任务、批准及其他角色绑定保持。
5. 只有能力汇总的已验证状态时仍待核对，管理准备不产生外部投递或创建登记。
6. 关联候选归档时保留原绑定及原返回；候选恢复后核对同一操作保存，不再投递。
7. 手动接续两次点击后才打开预填，可信受控回写保存新规划与旧规划历史，返回原功能保留输入且不开始业务。
8. 接续保存失败保留原当前绑定，恢复后仅保存同一结果；跨工程并发关联只有一个工程取得归属。
9. 同界面重新设计与恢复保持持续界面身份；独立工程副本不接管来源聊天。
10. 结合04验证未知创建仅核对原操作、原单次许可、待保存结果及晚到回写；结合05验证项目候选确认与历史任务保护。

## 统一集成复验

已合入统一集成 `06a8fba51513dce0a884df90cf014e47bbe172e6`，保留草稿恢复、资料访问以及对应受控宿主边界。同步发布保护在统一版本中再次验证，70项相关测试全部通过：

```text
node --test test/editor/conversation-availability.test.js test/editor/conversation-bindings.test.js test/editor/manual-binding.test.js test/editor/management-recovery.test.js test/editor/role-routing.test.js test/editor/pending-drafts.test.js test/editor/scoped-artifacts.test.js
```

## 真实接入与剩余验证

未打开、创建、删除或发送真实 Codex 聊天，未调用图片工具，未启动独立 Codex 环境或产品服务。

以上结果证明产品状态和恢复流程在受控边界的行为。真实客户端提供当前聊天元数据、用户手动发送后的可靠身份与项目归属回写，以及统一产品地址 `http://127.0.0.1:4325/` 的最终运行界面验收，由主代理汇总；受控返回不替代真实接入证据。缺少可靠适配的实际环境保持待核对并阻止受影响外部提交。
