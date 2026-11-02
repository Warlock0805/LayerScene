# 30：工程聊天归属与持续界面身份验证

## 公共接口

绑定元数据保存在工程顶层 `conversationBindings`，页面内容和冻结快照不增加字段。

| ProjectService 接口 | 参数与结果 |
| --- | --- |
| `conversationState(id, input = {})` | 可传 `pageId` 或 `interfaceId`。返回 `codexProject`、`planning`、`interfaces`、`sources`，以及当前 `interfaceId`、`editing`。 |
| `selectCodexProject(id, input)` | `{host, projectId, name, actor: 'user'}`。工程绑定一个稳定 Codex 项目；同一身份允许刷新展示名。 |
| `beginConversationCreation(id, input)` | `{role, pageId?, interfaceId?, operationId}`。返回 `{shouldCreate, creation, binding}`。只有首次登记保存成功后 `shouldCreate` 为 `true`。 |
| `finishConversationCreation(id, input)` | `{role, pageId?, interfaceId?, creationId, status, binding?, message?}`。`status` 为 `bound`、`unknown` 或 `failed`；成功结果提供 `{host, projectId, threadId, title}`。 |
| `bindConversation(id, input)` | `{role, pageId?, interfaceId?, operationId, actor: 'user', evidence, previousBindingId?, binding}`。关联或明确接续；接续须匹配当前绑定的 `id`。 |

`role` 为 `planning` 或 `editing`。编辑角色必须指定持续界面身份或其页面版本。每个角色槽保存 `current`、`history`、`creations`；明确关联记录另存 `associations`。`interfaces[].{id, pageIds, editing}` 表示一个持续界面与其多个页面版本。

宿主适配层负责核对真实 Codex 项目、聊天与角色，并在完成身份核对及持久绑定后派发业务。工程服务检查所提供的项目归属与本工程目录内的聊天独占关系；这些元数据本身不授予派发权限。创建中的 `creating` 与结果未知的 `unknown` 均返回原登记，不自动补建。`failed` 表示宿主已明确核对失败；新的稳定操作标识可登记另一次创建。保存失败时调用方不得派发，须继续保存或核对原创建。

编辑器仅提供已认证的只读入口 `GET /api/projects/:id/conversations?pageId=...`（或 `interfaceId=...`）。项目目录、可用性、选择、创建与关联的宿主接线属于任务 31；该入口不接受普通网页写令牌提交宿主验证结果。

## 身份与持久化

- 普通页面按独立界面登记。旧工程仅使用 `sceneRedesign.versions[].sourcePage.id`、`pageId` 和 `restores[].pageId` 的明确关系归并设计版本；同名页面保持独立。
- 打开旧工程按需补齐并保存身份映射，不改写原页面、请求上下文、输入摘要、批准或正式风格快照。
- 删除页面保留界面身份；撤销恢复保留当前绑定及创建记录。重新设计或恢复原内容创建的页面版本延续来源界面。
- 独立备份导入保留页面、素材字节及历史任务事实，生成新的工程和界面身份；当前项目、规划和编辑绑定为空。原绑定及创建登记保存在 `sources`，历史任务继续受既有副本执行限制保护。

## 验证证据

2026-11-02，任务工作区 `E:\LayerScene\.worktrees\chat-routing-30`：

`node --test test/editor/project-service.test.js test/editor/portable-project.test.js test/editor/scene-redesign.test.js test/editor/pages-reuse.test.js test/editor/page-deletion.test.js test/editor/layers-and-history.test.js test/editor/conversation-bindings.test.js`

58 项通过。新增测试按公共服务、编辑器真实脚本与临时 HTTP 边界验证：项目保存冷重开、并发点击与服务重启、创建未知、绑定保存中断后的原创建核对、明确接续、跨工程及跨角色独占、重新设计来源迁移、页面删除恢复、编辑撤销与独立副本隔离。回归覆盖原素材字节、正式风格、历史批准及迁移执行限制。

测试使用工作区内临时数据目录与 `listen(0)`，提升权限仅用于本机临时回环访问。真实宿主项目列表、选择/刷新/取消、创建聊天、派发及产品地址的交互闭环由任务 31–33 集成后验证。

最终集成结果：任务33固定4325完成同项目下A/B独立绑定、原页/重设计版本复用、页面删除恢复及正常重开；项目选择/刷新/取消和名称迁移由真实脚本/公共HTTP确定性覆盖。原10工程全部非聊天字段深相等、16原PNG摘要保持。任务30已关闭，当前证据与边界见[聊天归属验收矩阵](33-chat-routing-product-validation.md)。
