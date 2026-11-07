# 当前聊天接续组件制作

当前收到用户要求的聊天可以接续 LayerScene 工程的组件制作职责。当前入口只覆盖 `editing`；界面设计仍使用工程已有的 `planning` 归属。开发协调不增加持久业务角色。同一聊天不能同时承担两个职责，已有跨工程与历史聊天排他检查继续生效。

## 接入与核验

所有接口位于当前编辑器服务 `http://127.0.0.1:4325/`，沿用编辑器令牌、同源及本机访问检查。POST 请求使用 `X-LayerScene-Token`。接入者先保存工程，再按以下顺序调用：

1. `POST /api/projects/:projectId/current-session/begin`，正文包含 `confirmed: true`、`role: "editing"` 和稳定的 `operationId`。服务冻结工程、选定 Codex 项目、原组件制作绑定、工程聊天状态、连接代次、创建时间及有效期，并生成带随机挑战的普通文件。
2. 在当前聊天执行响应中的 `instructions.arguments`：`open_in_codex` 的唯一参数是 `target: {type: "file", path: "精确挑战文件路径"}`，使用默认当前聊天目标。宿主返回 `queued` 表示面板请求已登记，不证明文件已显示或任务已执行。
3. `POST /api/projects/:projectId/current-session/complete`，正文包含相同 `operationId`、`confirmed: true` 及当前 `threadId` 查询选择器。服务从原生本机索引独立核对真实项目归属、精确文件调用和摘要、调用参数、返回聊天及时间。客户端提交的身份和工具返回不作为证明。

缺少独立原生核验器时返回 503。工程项目、聊天状态或连接代次变化，以及过期或不匹配身份均拒绝发布。核验通过后复用工程的原子聊天绑定保存：原绑定进入历史，新绑定承接后续工作。原子保存失败时返回 `pending-save`，原绑定继续有效；重试同一 `complete` 核对并保存原操作。

绑定已保存而直接交付登记失败时返回 `pending-delivery`。当前绑定的请求保持阻止，可以重试同一接入操作完成登记。服务不会将此状态下的请求自动转为当前聊天的新排队回合。

## 请求领取与结果回流

首次完成登记时，响应包含 `sessionToken`，仅此一次发放。后续查询、重入、工程快照和导出不包含该明文凭据。凭据只由接入的当前聊天持有，并与编辑器令牌共同用于领取。默认接入有效期为 30 分钟，重入保留原截止时间。

- `GET /api/projects/:projectId/current-session/status?operationId=...`：查询接入状态、到期标记以及属于本会话的交付摘要，不返回 callback 凭据或信封内容。
- `POST /api/projects/:projectId/current-session/claim`：正文包含 `operationId`、`sessionToken` 和 `requestId`。只有精确匹配工程、绑定、目标聊天、宿主及职责的原请求可以领取。返回 `claimGranted: true` 时取得冻结交接文件的 `path` 与 `sha256`；重复领取返回 `false`，不能再次执行。

领取后先核对文件摘要，再读取原信封，沿其原 `callback` 提交结果。领取本身不授予图片调用、业务开始或平台权限。信封里的冻结输入、批准、调用账本及执行认证继续由原业务路径核对。旧请求保持旧聊天、旧目标和原回写认证；接续只影响后续新请求。

当前聊天的宿主诊断同样走直接领取，使用固定只读 runner 和原诊断 callback。诊断必须实际读取冻结资料，并由原生执行记录核验，才建立文件访问及回写能力；图片工具目录和实际原图读取仍各自取证。会话注册不建立这些能力。

## 私有目录

`start.js` 选择一个 `.current-sessions` 基目录：正常数据位置使用 `dataLocation.privateDirectory`，环境变量指定数据位置时使用工程根目录。挑战文件保存在其 `challenges` 子目录，直接交付信封保存在 `delivery` 子目录。原生身份适配器分别接收这两个精确目录，服务控制器使用同一基目录。记录与凭据不写入单个工程内容、素材或导出。

修改服务由主代理保存打开工程后在原地址重启。独立回归使用临时目录和随机本机端口；当前聊天接入的受控行为证据见 [S03 验证记录](../.scratch/workflow-reliability/evidence/S03-current-session-integration.md)。
