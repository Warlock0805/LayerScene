# 31：宿主与聊天路由接口

编辑器启动启用 `codex.routing:true`；控制聊天由 `LAYERSCENE_CONTROL_THREAD_ID` 指定，仅管理宿主操作。默认兼容接入 `createEditorServer({codex:{threadId,transport}})` 保留静态绑定，用于已有测试及明确的单聊天接入。

网页接口均使用现有 `X-LayerScene-Token`；GET 可以使用编辑器同源 cookie。

| 接口 | 输入 | 结果 |
| --- | --- | --- |
| GET `/api/host/projects` | 无 | `{projects:[{projectId,hostId,projectKind,label,path}],operation}`，缓存来自认证宿主结果 |
| POST `/api/host/projects` | `{operationId}` | HTTP 202，`{operation}`，显式刷新，不创建业务聊天 |
| POST `/api/projects/:id/conversations/project` | `{host,projectId}` | 任务30的完整conversationState；只能选已获取的local项目 |
| POST `/api/projects/:id/conversations/ensure` | `{operationId,role,pageId?或interfaceId?}` | `{state,binding,operation}`，角色为planning/editing |
| POST `/api/projects/:id/conversations/continue` | `{operationId,role,pageId?或interfaceId?,previousBindingId}` | 明确建立同项目接续；真实创建结果落盘前保留原current，成功后原current进入history |
| POST `/api/projects/:id/conversations/associate` | `{operationId,role,pageId?或interfaceId?,threadId,previousBindingId?}` | 同上，宿主核对后才持久绑定；接续必须带原binding.id |
| GET `/api/projects/:id/conversations/candidates?role=planning&pageId=...` | planning或editing | `{threads:[{threadId,hostId,projectId,title}],operation}`，仅返回已选项目，排除其他工程/角色/界面占用及本副本历史来源 |
| POST `/api/projects/:id/conversations/candidates` | `{operationId,role,pageId?或interfaceId?}` | HTTP 202，`{operation}`，通过真实宿主刷新候选 |
| POST `/api/projects/:id/conversations/reconcile` | `{operationId,creationOperationId,role,pageId?或interfaceId?}` | 原结果已保全时直接恢复绑定；原结果未知时派发只读核对管理操作，不再创建 |
| POST `/api/projects/:id/conversations/open` | `{operationId,role,pageId?或interfaceId?}` | 同上，只打开已验证绑定 |
| GET `/api/host/operations/:operationId` | 无 | `{state,binding,operation}`；有已持久真实结果时继续保存同一绑定，不重新创建 |
| GET `/api/projects/:id/conversations?pageId=...` | 可选 `editorContext=1` | 任务30完整结构，`codexProject/planning/interfaces/interfaceId/editing/sources`；编辑器上下文另带同一时点的完整 `project` 快照，用内容核对后同步修订 |

操作投影 `operation={operationId,kind,state,delivery,workspaceId,role,interfaceId,message,binding?}`；不含管理凭据、claim或原工具返回。外层state为bound、completed、pending、unknown、failed。operation.state区分prepared、claimed、creating、result-received、bound、completed、failed、unknown，delivery.status只表示管理队列submitting/queued/failed/unknown，不等于创建成功。

首次ensure示例：`{state:"pending",binding:null,operation:{operationId:"稳定标识",kind:"threads.create",state:"prepared",delivery:{status:"queued"},...}}`。轮询原operationId，bound后取binding.threadId；unknown表示待核对原创建，不另调新操作建聊。GET操作可恢复已保存的原工具返回与未保存的工程绑定。

五类业务桥的GET binding保持只读，动态模式返回 `{targetThreadId:null,routing:"project-conversations",sessionToken,transport}`。对象编辑与组件制作走editing；清单分析、视觉稿、整套规划走planning。网页按冻结工程/界面先ensure，再原样提交原requestId/text/context；动态目标可传null或实际binding.threadId。无绑定时服务先登记管理创建并返回409，尚未运行业务prepare或消费批准。恢复、读取与重传原请求时按原requestId认证，不先解析新绑定、不替换旧targetThreadId。

管理消息只发送到控制聊天。`/api/host/operations/:id/{claim,begin-create,result}`只接受该操作的专用Bearer与inputDigest，网页写令牌无效。claim返回冻结request和claimId，begin-create持久后仅一次execute:true。result保全原工具返回后核对项目/host/角色/工程/界面并保存绑定；保存失败只重送同一结果或GET原操作恢复。初始化图片上限0，不含正式业务与业务凭据；正式业务另用唯一请求与独立回写凭据。

管理消息使用独占文件保存完整指令与原信封。私有记录路径为`<工程根>/.host-operations/<SHA256(operationId)>.json`，其中`managementMessage={path,sha256}`是本次原消息的精确指针，只读取该指针并核对字节摘要。网页操作投影不返回指针或凭据，不扫描消息目录。

确定性HTTP测试仅证明本地协议。实际工具可用性、5个同项目local聊天创建及归属、初始化零图片和真实分析/编辑认证业务已由任务33完成；关联、故障与接续保持确定性验证边界。最终结果见[聊天归属验收矩阵](33-chat-routing-product-validation.md)。

2026-11-02 确定性验证：`node --test test/editor/host-routing.test.js` 9项通过，覆盖单次许可、五类入口角色门禁、无任务/额度副作用、并发独占、完整MCP创建返回、clientThreadId拒绝、保存中断冷恢复、未知原创建核对、换绑后原凭据回写、原组件任务及批准预算接续、独立副本来源隔离、管理宿主先领取后队列回执和私有消息指针。相关既有桥、页面请求、对象编辑、规划、视觉稿、整套规划与组件恢复回归106项通过。测试仅临时回环端口与受控外部依赖。

关联已有聊天通过associate完成；明确新建接续通过continue冻结previousBindingId，保留当前绑定至真实结果落盘。ensure在已有current时复用当前绑定。

## 工作台与内部派发

网页“项目与聊天”按真实名称选择local项目与宿主候选聊天，设置及读取不创建业务聊天。动态桥每次正式提交重新读取binding，并按冻结工程、页面与角色预检。五类桥GET binding的targetThreadId为null，不能作为长期缓存的聊天目标。

内部工程协调入口在进入业务事务前预检聊天，待连接响应为HTTP409并含`conversationWait:{projectId,role,pageId,operation?}`。网页仅对这种明确尚未派发的响应等待并继续原冻结输入；未知业务请求不重投。连续创建及风格制作先保留同一持久批次，真正需要新制作时才等待编辑聊天；全复用及暂停走确定性工程服务。

`conversation.handoff`冻结工程文件路径、修订、角色、持续界面和页面版本，以及规则文件、正式风格、参考、清单、批准、素材版本和任务索引。实际任务context及原回写版本保护保持权威，交接不复制全部聊天历史。

完整宿主项目目录允许非local项目的hostId为null；网页展示与项目选择仍限定具备hostId/path的local项目。项目目录在冻结结果摘要之前校验，错误目录可在同一操作纠正。真实list_threads的`id`须由宿主适配映射为协议的threadId，项目归属使用真实projectId/hostId。

## 新建聊天的原生项目归属证据

`threads.create` 在同一持久单次许可直接取得正式 `threadId/hostId` 后，先通过 `list_threads` 核对实际项目。如果目录不可用且原创建返回缺少项目字段，控制聊天可仅对该次实际新建的精确聊天调用原生 `move_thread_to_project`，明确归入冻结 `request.projectId/expectedHostId`，使用成功回执确认三项身份。关联已有聊天、只有 `clientThreadId` 或创建结果未知时不使用此路径。归属失败或未知时继续核对原操作；不再次创建或重投业务。

结果保留原 `toolResult` 为完整创建回执，并携带 `evidence.projectAssignment={tool:"move_thread_to_project",operationId:request.operationId,toolResult:完整原生归属回执}`。服务核对该字段仅用于 `threads.create`，已有 `createStarted` 单次许可，原创建身份与原生回执的 `threadId/hostId` 一致，回执 `projectId` 等于冻结项目；错误身份、失败回执和其他操作均拒绝。两份完整回执由同一私有管理记录保全，网页投影和工程备份只包含已验证绑定。
