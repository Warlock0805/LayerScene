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

## 固定地址与最终适用验收

root在 `http://127.0.0.1:4325/` 打开原专项工程`dc7daf79-1057-486a-8633-ed49b722933c`，原主聊天`01a1b40e-a7d4-7b20-9b74-a8a631366c26`两职责仍在。显式“核验当前聊天”实际显示“可用·主聊天空闲”，时间`2026-11-10T08:38:40.807Z`。原记录挑战过期时按实际显示待核对，没有将可用性检查扩展为延长旧挑战或业务许可。

管理入口“核对已记录操作”“停止等待”“重新连接”均有准确反馈，返回同一画布及完整原输入；产品冷开后原记录与历史零图片草稿保持。源主聊天另在`2026-11-10T09:22:21.050Z`实际核验可用/空闲；源及新候选的独立原生挑战、双职责保存和冷开分别提供真实宿主能力辅助证据。见[root现场记录](../../open-tasks-20261110/browser-acceptance.md)、[源双职责持久快照](../../open-tasks-20261110/local-qa-snapshot-114.json)、[候选独立挑战完成](../../open-tasks-20261110/candidate-current-complete.response.json)及[候选另一职责复用](../../open-tasks-20261110/candidate-main-reuse-editing-02.response.json)。

失效元数据、明确关联接续、取消、保存失败、并发、其他职责及原请求保护，按本票约定由177项、原owner26项与精确2项软件证据证明；现场证明实际状态、时间、管理入口、返回及冷开。真实项目更换属于P05，不能当作“同项目真实失效后换另一聊天”的现场样本。

本票未删除、归档或移动真实聊天，也没有新增同项目真实失效替换样本；这些属于真实现场证据分类边界。票内明确要求受控元数据制造失效及受控外部返回验证全链，现已满足，不把另造真实破坏场景作为完成前置。八项适用条件全部成立，任务填写`Resolution: completed`，保留Status和历史评论；图片质量与真实故障不作外推。

## 当前聊天有效期联动复验

软件补修6075c431合入3c19afad，保留原最终提交门禁，并把现有inspectBinding接入预检。公开HTTP新用例明确断言过期ready:false、available及fileAccess=verified保持、原operation续期缺新证据拒绝、新受控原生事件后成功恢复。新界面用例具体覆盖planning主记录的editing复用、精确挑战、失败反馈、双绑定不变及返回原文；关联五文件139/139，合并增量14项通过。见[专项证据](20261110-P06-current-session-ttl.md)。

当前4325浏览器与[公开预检](../../open-tasks-20261110/target-text-preflight-03.response.json)证明独立到期阻塞、原操作本地准备入口及返回输入。原奖励revision105和摘要、验收副本revision117/5页/双绑定保持。根产品源码3c19afad，PID4836；实际动作见[现场](../../open-tasks-20261110/browser-acceptance.md)。

真实核验保存点击被平台审批拒绝、未执行，没有实际HTTP403或真实续期成功；额外原生打开、身份投递及业务尚未发生。本票第8项明确允许受控元数据/外部返回，requirements-map的P06/C08沿同一口径；新增两条受控成功/失败证明与实际到期准备/返回组合满足本票适用条件，不额外加入真实身份续期作为本票前置。Resolution恢复completed；U02文字回流和P12同链业务保持各自未验条件。

## 同原操作真实续期补充

用户另行批准1次身份续期并重载插件后，原candidate-main-zero-20261110-01a1c4c5沿精确挑战ea325f8c-a215-4470-99db-b6fc51ee024c.json完成原生open_in_codex，产品原入口核验保存成功；公开状态ready且未过期、原文字预检ready:true。随后唯一原文字请求实际回流，本地采用保存及冷重开通过。详见[真实链](../../open-tasks-20261110/zero-text-01.real-chain.md)。该新增证据只适用于原操作同聊天续期，不外推删除、移出等未真实制造的分支；原受控139项与此前平台拒绝分别保留。
