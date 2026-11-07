# 当前聊天统一承接工程工作

当前收到用户要求的聊天统一承接同一 LayerScene 工程的界面设计与组件制作，用户在当前聊天沟通并取得结果。`planning` 与 `editing` 是内部业务职责：同一个经独立原生身份核验的当前聊天可以分别接续两者，使用各自的工程绑定、请求、回写凭据及预算。开发协调不增加持久业务角色。已有分职责工作聊天作为兼容路径保留。

## 接入与核验

所有接口位于当前编辑器服务 `http://127.0.0.1:4325/`，沿用编辑器令牌、同源及本机访问检查。POST 请求使用 `X-LayerScene-Token`。接入者先保存工程，再按以下顺序调用：

1. `POST /api/projects/:projectId/current-session/begin`，正文包含 `confirmed: true`、`role: "planning"` 或 `role: "editing"` 和稳定的 `operationId`。服务冻结工程、选定 Codex 项目、对应职责的原绑定与聊天状态、连接代次、创建时间及有效期，并生成带随机挑战的普通文件。两职责使用独立操作标识，各自核验及保存。
2. 在当前聊天执行响应中的 `instructions.arguments`：`open_in_codex` 的唯一参数是 `target: {type: "file", path: "精确挑战文件路径"}`，使用默认当前聊天目标。宿主返回 `queued` 表示面板请求已登记，不证明文件已显示或任务已执行。
3. `POST /api/projects/:projectId/current-session/complete`，正文包含相同 `operationId`、`confirmed: true` 及当前 `threadId` 查询选择器；可提供与原操作一致的 `role`。服务从原生本机索引独立核对真实项目归属、精确文件调用和摘要、调用参数、返回聊天及时间。客户端提交的身份、模式标记和工具返回不作为证明。

工程尚未选择 Codex 项目时，在 `begin` 中提供 `codexProjectId` 查询选择器。其值来自当前聊天的实际 Codex 项目；服务仍须独立核对原生项目表、聊天归属及精确挑战文件事件。项目名称采用原生核验结果，项目选择和首个职责绑定在同一次原子保存中发布，核验失败或保存失败时两者都保持未绑定。已有项目选择时，选择器必须与之相同。该路径无需先读取编辑器的项目候选目录，也不创建聊天。

缺少独立原生核验器时返回 503。工程项目、聊天状态或连接代次变化，以及过期或不匹配身份均拒绝发布。核验通过后复用工程的原子聊天绑定保存：原绑定进入历史，新绑定承接后续工作。原子保存失败时返回 `pending-save`，原绑定继续有效；重试同一 `complete` 核对并保存原操作。

跨职责共用仅适用于同一工程、同一宿主、同一 Codex 项目及同一真实当前聊天，而且已有相关绑定也必须由服务发布 `current-session-open-v1` 模式证明。服务在全局绑定锁内、写盘前重新核验原生身份，并在原子发布同步窗口核对冻结状态及连接代次。普通关联或正文自报标记不能开启共用；跨工程和副本历史来源保持排他。接续一侧职责不改变另一侧已经冻结的绑定和会话。业务开始前仍独立核对实际聊天可用性与项目归属。

绑定已保存而直接交付登记失败时返回 `pending-delivery`。当前绑定的请求保持阻止，可以重试同一接入操作完成登记。服务不会将此状态下的请求自动转为当前聊天的新排队回合。

## 请求领取与结果回流

每个职责首次完成登记时，响应包含独立的 `sessionToken`，仅此一次发放。后续查询、重入、工程快照和导出不包含该明文凭据。凭据只由接入的当前聊天持有，并与编辑器令牌共同用于领取。默认接入有效期为 30 分钟，重入保留原截止时间。

- `GET /api/projects/:projectId/current-session/status?operationId=...`：查询接入状态、到期标记以及属于本会话的交付摘要，不返回 callback 凭据或信封内容。
- `POST /api/projects/:projectId/current-session/claim`：正文包含 `operationId`、该职责的 `sessionToken` 和 `requestId`；可提供与原操作一致的 `role`。只有精确匹配工程、绑定、目标聊天、宿主及职责的原请求可以领取。两职责的令牌及请求不能交叉使用。返回 `claimGranted: true` 时取得冻结交接文件的 `path` 与 `sha256`；重复领取返回 `false`，不能再次执行。

领取后先核对文件摘要，再读取原信封，沿其原 `callback` 提交结果。领取本身不授予图片调用、业务开始或平台权限。信封里的冻结输入、批准、调用账本及执行认证继续由原业务路径核对。旧请求保持旧聊天、旧目标和原回写认证；接续只影响后续新请求。

当前聊天的宿主诊断同样走直接领取，使用固定只读 runner 和原诊断 callback。诊断必须实际读取冻结资料，并由原生执行记录核验，才建立文件访问及回写能力；图片工具目录和实际原图读取仍各自取证。会话注册不建立这些能力。

设计类零图片任务可从界面设计工作区“获取设计建议（零图片）”提交。它复用当前创作要求草稿，支持空白工程，经 `planning` 原绑定交付并展示文字建议。公开入口为 `/suite-request` 的 `phase:'design-advice'`，固定图片上限 0；协议见[设计建议](suite-plan.md)。该任务的宿主诊断采用 `context:{kind:'suite-plan',pageId}`，核验文件访问及回写能力。

同一真实聊天完成两个职责接入后，界面设计和组件制作工作区均显示“工程主聊天”，并共享已保存的聊天名称与绑定提示。查看聊天管理或切换工作区不提交业务；草稿继续保留。业务请求仍经各自职责核验可用性。

## 私有目录

`start.js` 选择一个 `.current-sessions` 基目录：正常数据位置使用 `dataLocation.privateDirectory`，环境变量指定数据位置时使用工程根目录。挑战文件保存在其 `challenges` 子目录，直接交付信封保存在 `delivery` 子目录。原生身份适配器分别接收这两个精确目录，服务控制器使用同一基目录。挑战、私有接入记录、明文会话令牌和 callback 凭据保持在私有目录。有限 `current-session-open-v1` 模式证明随职责绑定保存于工程，其中只有工程、职责、操作、宿主、项目、聊天与挑战摘要，不包含明文凭据。

修改服务由主代理保存打开工程后在原地址重启。独立回归使用临时目录和随机本机端口；当前聊天两职责接入的受控行为及真实验收操作见[任务 01 证据](../.scratch/unified-project-coordination/evidence/01-current-session.md)。

## 主聊天复用、唤醒与连接续期

已核验当前主聊天可通过 `POST /api/projects/:projectId/current-session/reuse`，正文 `{confirmed:true,role}`，为尚未绑定的另一职责保存独立绑定与交付会话。服务复核原生挑战及当前工程归属，并发准备沿同一记录复用；已有其他职责聊天须走明确接续。准备原草稿时会优先使用该路径，输入、批准和原请求身份保持原记录。

当前聊天直接交付保存冻结信封后，通过既有 `codex queue` 向同一聊天发送领取通知。通知只携带原请求的限定领取入口，凭据保存在私有消息文件。原生通知使用 `Authorization: Bearer <限定领取凭据>` 访问原 `current-session/claim`，正文为 `operationId`、`role`、`requestId`。该凭据只能领取这一个请求；编辑器直接领取与通知领取共用持久互斥。`claimGranted:false` 表示原请求已领取，接收者结束该通知。队列回执、唯一领取和实际业务开始分别记录；实际业务仍以原 callback 的认证回写为准。

生产服务通过宿主明确提供的 `CODEX_APP_TOOLS_PIPE_PATH` 对既有桌面连接执行只读 `tools/list`，不携带执行器聊天身份；没有连接、断连及响应结构不兼容分别返回待连接、不可达及待核对。限定聊天的原生 `thread_turns` 提供最近忙闲状态。主聊天忙碌时保留排队；空闲时由既有桌面的队列唤醒机制处理，真实零图片业务唤起及原认证回流已取证。同一客户端重开后仍先核对原在途请求与未知结果；当前不自动发现变化后的 pipe。若宿主重开使 pipe 变化，由主代理先保存打开工程，再以宿主提供的新 pipe 在原 4325 地址重启普通 Node 服务。此维护操作不等于宿主重开一次继续已验收。

连接到期后，按以下原操作续期，不重新提交业务：

1. `POST .../current-session/renew-begin`，正文 `{confirmed:true,operationId:原接入操作}`。
2. 在同一工程主聊天执行返回的 `open_in_codex` 默认目标参数，打开精确新挑战文件。
3. `POST .../current-session/renew-complete`，正文 `{confirmed:true,operationId:原接入操作,threadId:原主聊天}`。

续期保持原 `binding.id`、原会话凭据及已排队请求，只延长经过新原生证据核验的交付有效期。由同一原接入记录复用的职责一并续期；原先分别登记的职责按各自原接入记录核验。Windows 私有记录短暂读占用仅有界重试同一临时文件，持续失败沿原续期操作核对。

编辑器首次创建使用产品启动时继承的真实桌面调用者与既有管道。用户确认“准备主聊天并开始”后，先选择真实 Codex 项目；服务保存工程与所选项目的唯一创建许可，独立核对继承调用者，再通过当前安装的正式桌面 MCP 包装读取项目目录并创建一次。调用者只提供工具上下文，新目标仍须完成下述独立原生挑战，才能保存绑定并继续原已确认草稿。HTTP 输入不能替换调用者，正式包装自行分配关联标识；服务不设置模型回合身份、不调整工具审批配置。缺少继承上下文时沿连接单打开 Codex 预填说明，或选择已有主聊天。

创建返回及结构化拒绝保存在私有原操作中；结果未知、服务冷重开和原返回保存失败均核对该操作，不重复创建。已返回的新聊天在原生目录尚未可读时保留返回并等待核验。受控 HTTP、界面及 MCP 边界已验证上述软件流程，真实自动创建仍需专项新聊天的具体授权与桌面验收。真实空闲零图片业务已通过原队列自动投递并认证回流；诊断纠正与业务自动执行分别记录。当前能力边界见[专项矩阵](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)及[02 实施证据](../.scratch/unified-project-coordination/evidence/02-coordinator-routing.md)。

诊断的唯一领取响应还包含 `instructions:{tool:'functions.exec',code}`。仅本次 `claimGranted:true` 的接收者原样执行此固定公开代码；重复领取不返回执行指令。代码通过既有诊断 runner 处理限定资料及原 callback，不在通知中展开认证信封。

客户端连接代次变化时，`renew-begin` 为当前代次冻结全新挑战；`renew-complete` 要求该代次未再次变化且重新核验原宿主、项目及聊天一致，才更新私有连接代次并续接原请求。原绑定与业务批准保持，未经新核验的旧会话继续拒绝领取。

## 首次选择现有主聊天

新工程从“前往绑定项目”进入“项目与聊天”，可按本机原生只读项目目录选择项目及其中现有聊天。目录和候选只提供选择依据，不证明客户端在线或聊天已绑定。确认后，服务冻结所选项目、聊天及有界挑战，通过既有桌面队列向该聊天发送零图片核验通知。

目标聊天核对挑战文件摘要，并以默认目标调用原生 `open_in_codex` 打开精确文件；随后向通知中的本机 `current-session/complete` 限定入口回写。服务独立核对原生调用、回执、项目、连接代次和原选择后保存绑定。重复确认和同次回写不另发通知；接收未知时核对原操作。核验通知及绑定均不授予业务执行权，业务继续使用原草稿和单独批准。

## 离开视图与一次继续

关闭或切换聊天视图不撤回原请求、执行者、调用或图锁。退出宿主、断连与明确暂停分别处理；服务在线和队列回执不证明模型仍在执行。任务中心保留原请求状态、在途记录、原工作流、批准与原预算，编辑和已有素材仍可使用。

任务中心“继续（先核对原执行）”调用 `POST /api/projects/:projectId/continue-task`，正文 `{stage:"component"|"visual"|"analysis",requestId}`，使用编辑器认证。它先补存已收到的同一原返回；明确暂停保持暂停。没有可确认原调用结果的任务只显示具体阻塞，不重新提交业务。原请求仍在既有队列时继续等待同一请求。

图片级任务存在原 owner 时，服务核对原 request、attempt、executor、runId、图锁、冻结输入、批准及客户端连接代次，并将一次零图片核对沿原已核验主聊天交付。重复点击、刷新和服务冷重开沿同一核对记录；接收未知不重新投递。原 `recover-generation` 与 `continue-generation` 入口也使用此门禁。

原主聊天实际调用 `collaboration.list_agents`，保留同一次完整返回，通过原请求的限定 callback 回写 `operation:"execution-reconcile"`。本机适配器只读取原主聊天精确原生日志，在本次挑战窗口核对 `namespace:"collaboration"`、`name:"list_agents"` 的实际调用、同 `call_id` 与 `turn_id` 的完整返回，精确匹配 `agent_name`。`agent_status:"running"` 表示等待原 owner；`agent_status:{completed:字符串}` 只说明该回合结束，不解析其中内容推断调用结果。

原 owner 回合结束且原账本核对通过时，只有本次直接回执中的 `application.ownerContinuation` 允许主聊天用 `collaboration.followup_task` 接续同一 owner。此接续指令持久只发放一次，重复回写返回 `resumeGranted:false`；它不授予图片调用。未知 attempt、未保全返回、原锁问题、冻结范围或连接代次变化均阻塞依赖范围。不能核对原执行者或宿主不支持该能力时保留原 owner 与素材，不接管写入。

受控 HTTP、界面模块和服务冷重开回归属于软件验证；真实关闭聊天视图、退出宿主与重开、原生执行者接续及实际浏览器验收分别取证。

初始聊天响应等待只覆盖尚未成功登记执行开始的阶段。原限定 callback 的 `execution-start` 经服务端身份、原领取及图级 owner 检查成功后解除该等待；排队、仅领取或自报进度继续受初始超时约束。`reasonCode:"response-timeout"` 与实际执行未知的 `execution-unknown` 分别记录，解除初始等待不证明模型持续在线，也不续租原 skill 锁。

当前 attempt 的原 PNG、完整返回、候选摘要和原阶段保存状态全部核验成功且没有在途调用时，真实 completed 证明可允许同 owner 审核已有候选。原请求仍未知时，接续范围为 `candidate-review`，普通检查或运行回写保持未知；只有同 attempt、同候选摘要的有效 `commit-reviewed` 或 `reject-reviewed` 服务端回执才解除对应未知。后续阶段继续经过原 `advance`、原批准额度和隔离门禁，不重发原 attempt。

已知候选的过期锁仅在身份匹配、原范围有效且未暂停时准备官方恢复。直接接续回执携带 `requiresResume:true` 与 `resumeArguments`；主聊天只唤起同一原 owner，由该 owner 沿原 callback 提交 `resume`。服务再次核对候选、检查点和暂停后调用既有官方恢复，核对过程本身不写图级账本。原锁缺失、损坏、身份不符或方向已替换时保持阻塞；迟到恢复授权不解除明确暂停。冻结工作流版本与文件内容保持。

## 制作与交付

工程主聊天核对范围与完整批次确认后，按[单图协调](component-image-coordination.md)、[多图系列调度](component-batch-scheduling.md)和[透明回退隔离](component-alpha-isolation.md)组织执行。合格素材与独立文字沿[界面装配](scene-assembly.md)进入原工程；素材合格、缺件和整屏需要调整分别表达。[方向替换](direction-replacement.md)从两个工作区的任务中心进入，只影响明确的旧范围。真实调用、实际浏览器与受控验证的完成情况统一见[专项验收矩阵](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)。
