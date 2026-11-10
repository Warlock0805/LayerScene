# 主聊天失效检查与明确接续验收

日期：2026-11-10。任务：[连接06](../issues/06-work-chat-availability-continuation.md)。代码基线：`1c15370e727f01ad49293ada5c40b8175c164d61`。实施分支：`codex/ot-p06-20261110`。

## 当前行为

工作聊天按已保存身份核对宿主、聊天、实际项目、连接代次及核验时间。原生索引能够独立确认当前项目时，聊天处于另一个项目显示 `moved`；原项目关系、当前项目关系或索引结构无法可靠核对时显示 `unknown`。索引缺项保持待核对，明确删除依据由可信外部元数据提供。失效关系保留当前绑定，明确接续后把原绑定放入历史，后续新请求使用新身份。

本次改动位于 `src/editor/local-codex-identity.js` 的 `verifyAvailability`：原绑定项目核对未命中时，复用已有精确聊天归属核验。新测试经公开 HTTP 使用隔离 SQLite 元数据，先确认可用、再移到另一已存在项目、服务冷重开并重新核验，最后核对索引缺项的待核对状态。原绑定、其他职责及投递数保持。

## 条件与证据

| 验收项 | 已证内容 | 证据边界 |
| --- | --- | --- |
| 保存绑定、代次、已知失联与时间 | 已保存记录先待核对；业务预检重查具体聊天；服务重开保留最后状态与时间，连接代次漂移拒绝发布 | `conversation-availability`、`management-recovery`、`current-session` 公开 HTTP 与持久文件 |
| 删除、归档、移动、不可达、未知 | 可信元数据逐项区分；异常、错宿主、自报删除与索引缺项保持未知；生产原生适配器现可识别确切移动 | `conversation-availability` 新原生索引测试与既有故障元数据测试；真实不可达复用下述主聊天02 |
| 明确接续入口、说明、取消、返回 | 角色核验入口显示原因及时间；兼容手动接续两次明确操作；有效其他职责可管理准备；返回原画布保留输入 | `conversation-availability`、`manual-binding` 页面模块及公开服务；真实入口、失联提示和返回复用主聊天02 |
| 归属、未知及保存失败 | 当前聊天独立原生挑战后接续；错项目、跨工程及副本历史拒绝；未知创建核对原操作；原返回保存失败保留当前绑定及已取得结果 | `current-session`、`conversation-bindings`、`manual-binding`、`management-recovery` |
| 原请求、预算、批准、审核 | 旧请求原 callback 可回流；新主聊天不能领取旧请求；换绑后原制作恢复仍沿旧聊天，批准及分配预算保持；未知即使有余额仍不重新派发 | `current-session` 的“接续前旧请求”、`host-routing` 精确两项、`task-continuation` 全组 |
| 冷重开、重复及双职责 | 当前与历史身份持久一致；重复操作幂等；跨工程并发仅一方取得归属；同工程经独立核验的主聊天双职责各有 binding/session | `conversation-bindings`、`current-session`、`management-recovery`；真实双职责与保存重开复用主聊天01 |
| 准备后返回与单项保护 | 仅身份准备不发业务；返回保留原输入；失效一侧、晚到旧核验与换绑只影响对应角色，独立有效职责和业务保持 | `conversation-availability`、`manual-binding`、`current-session` 页面模块及 HTTP |
| 故障与接续全链 | 隔离元数据和受控外部返回覆盖故障、接续、保存、冷重开及保护；用户真实聊天保留 | 本票受控测试与适用历史真实证据分别取证 |

## 验证结果

采用已确认的公开工程 HTTP、工程服务与现有页面模块测试边界，应用 `tdd`。移出项目切片先出现 `unknown !== moved` 的行为红灯，再补上述局部实现取得绿灯。默认沙箱的临时原子保存 `EPERM` 与 localhost `EACCES` 属于环境阻挡；获得普通 Node 测试提权后才取得行为结论，未启动独立 Codex 环境。

最终六组：177/177 通过，退出0。

```text
node --test test/editor/conversation-availability.test.js test/editor/current-session.test.js test/editor/conversation-bindings.test.js test/editor/manual-binding.test.js test/editor/management-recovery.test.js test/editor/local-codex-identity.test.js
```

原owner、批准、预算、暂停、未知与服务冷重开：`test/editor/task-continuation.test.js` 26/26 通过。该组与上述六组首轮一起执行，203项中202项通过；唯一失败为原生适配器旧项目不匹配的断言仍期望 `unknown`。该断言已按当前可核对实际归属改为 `moved` 并核对真实 `projectId`，最终六组177项包含此修改。该断言修改后，原owner实现和本组相关依赖未再变化，26项结果仍适用。

原制作换绑与接续精确复验：2/2 通过，退出0。

```text
node --test --test-name-pattern='明确建立接续|组件原任务在换绑|关联.*跨工程|当前主聊天' test/editor/host-routing.test.js
```

新增移动、冷重开及索引缺项切片最终1/1通过。`git diff --check` 通过。测试临时服务使用 `listen(0)`，图片调用0。

## 真实证据复用及限制

- [真实主聊天双职责绑定](../../unified-project-coordination/evidence/01-real-bindings.json)及[保存重开](../../unified-project-coordination/evidence/01-saved-reopen.json)：工程 `dc7daf79-1057-486a-8633-ed49b722933c`，真实主聊天 `01a1b40e-a7d4-7b20-9b74-a8a631366c26`，两职责独立绑定，revision8、设计请求completed、maxCalls0与productionAuthorized:false。
- [实际浏览器连接、恢复、返回与重开](../../unified-project-coordination/evidence/02-real-browser-final.md)：产品地址 `http://127.0.0.1:4325/`；真实不可用连接恢复为同一主聊天可用、原请求仅核对、原草稿恢复、返回保存成功及全新Chrome重开。后端 `83c54f1`、前端 `cf94848`；本次未修改前端或这些保存路径。该记录的后台events采集不完整，适用范围为已记录动作与最终状态。
- [真实宿主重开保全](../../unified-project-coordination/evidence/05-real-host-reopen-preservation.json)及[原执行恢复](../../unified-project-coordination/evidence/05-history-recovery.md)：同一原owner、原请求、批准、attempt、预算和原返回保全。证明原执行恢复，不把它等同于另一个新主聊天替换失效关系。

本轮未操作产品服务及实际浏览器。删除、归档、移动和明确替换失效关系的新增场景使用本票约定的受控元数据与原生索引；真实宿主身份、连接失联、返回和重开复用上述专项证据。当前原生索引缺项无法判定真实删除，产品按待核对反馈。

## 待root复核

本次集成后的实际浏览器入口、反馈、返回及重开尚待root取证，第3及第7条验收暂不勾选，本票保持开放。由root维护 `http://127.0.0.1:4325/`，在已授权专项工程实施：

1. 保存已打开工程，记录当前主聊天两职责、原请求状态、原输入和选择。
2. 进入“项目与聊天”，显式核验现有主聊天，核对状态、最后核验时间及操作反馈；取消任何尚未确认的关联操作，返回原画布，核对输入与选择。
3. 保存并等待成功提示；重开同一工程，核对当前与历史绑定、原请求及本地成果，再返回原画布。

上述动作无需创建聊天或业务提交。新增的“真实失效关系→另一个合法新主聊天→保存返回”现场样本仍缺；现有主聊天01的首次双职责绑定、02的同主聊天恢复以及05的原owner恢复分别只能证明其记录的链路。若要追加真实替换，先具备本工程可合法接续的已授权真实候选及用户明确的替换决定，并保留旧请求快照；受控故障和替换软件结果已如上取证，不应为制造故障删除、归档或移动真实用户聊天。
