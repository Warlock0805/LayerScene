# 与 Codex 聊天通信

完整编辑器按工程保存Codex项目，项目规划与长期界面编辑分别路由；网页入口见[编辑器使用说明](editor.md#项目与聊天)，归属规则以[权威规格](../.scratch/layerscene/spec.md#聊天归属与阶段路由)为准。真实宿主链路按[任务33验收矩阵](../.scratch/layerscene/evidence/33-chat-routing-product-validation.md)记录，区分已绑定、已派发与实际完成回写。显式传入静态threadId的消息桥仍支持单聊天接入与独立测试。

## 启动

需要 Node.js 22 或更高版本。运行时只使用 Node.js 内置模块，不需要安装依赖。

在项目目录运行：

```powershell
$env:LAYERSCENE_CODEX_EXECUTABLE = 'C:\Users\Administrator\AppData\Local\OpenAI\Codex\bin\896a0166b774037a\codex.exe'
npm start
```

在 Codex 内置浏览器打开 <http://127.0.0.1:4325/>。`npm start` 与 `npm run editor` 均启动包含聊天通信的完整编辑器。创建或打开工程后，选中对象使用“通过 Codex 修改”，或进入“参考图与组件清单”提交分析；明确点击提交后才调用消息队列。产品服务由主代理统一维护，子代理沿用此地址；保存与同址升级约定见 [编辑器](editor.md)。

配置通过启动进程的环境变量传入：

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `LAYERSCENE_CONTROL_THREAD_ID` | `LAYERSCENE_THREAD_ID`或既有控制聊天 | 宿主管理操作的控制聊天UUID；工程业务使用各自持久绑定 |
| `LAYERSCENE_THREAD_ID` | `01a18b5e-80fa-7bb1-8a3f-2d5ebe268797` | 控制聊天的兼容配置 |
| `LAYERSCENE_EDITOR_PORT` | `4325` | 完整编辑器端口；当前产品与验收使用默认值 |
| `LAYERSCENE_EDITOR_ROOT` | 当前用户稳定数据位置，见[编辑器](editor.md#数据位置) | 显式工程根目录；优先于本机已保存配置 |
| `LAYERSCENE_CODEX_EXECUTABLE` | `codex` | 当前安装版可执行文件 |
| `LAYERSCENE_RESPONSE_TIMEOUT_MS` | `120000` | 等待实际回写的时间 |

使用当前既有Codex宿主与`queue`接口。控制聊天依据网页记录的操作列项目、核对真实项目归属、按单次许可创建同项目local聊天及打开聊天；工程业务在真实绑定落盘后派发。初始化图片调用上限0，不执行业务。协议及认证接口见[宿主路由接口](../.scratch/layerscene/evidence/31-host-routing-interface.md)。

## 状态与回写

完整编辑器使用 `/api/codex` 与 `/api/planning-codex` 命名空间，分别提交对象修改和参考分析，详见 [对象修改协议](codex-editing.md) 和 [参考规划协议](reference-planning.md)。下述 `/api/requests` 为独立消息桥的测试协议；它由自动化测试以 `listen(0)` 驱动。旧文件入口 `src/bridge/start.js` 同样进入完整编辑器。

消息桥的网页提交通过 `POST /api/requests` 进入本地服务，再以参数数组运行 `codex queue --thread <UUID> --message <消息>`。用户文字不会进入 shell 命令字符串。

队列适配器对完整命令计算含参数转义的保守 UTF-16 长度上界；超过 24000 时，将完整指令及冻结信封原样写入服务工程根目录 `.component-requests/queue-messages/` 的独占 UTF-8 文件。启动配置通过 `createQueueTransport({messageDirectory})` 提供该绝对目录。短队列消息使用 `LAYERSCENE_REQUEST_FILE_JSON` 携带绝对 `path`、原字节 `sha256`、`requestId` 与 `targetThreadId`；同一既有聊天须先完整读取指定文件、核对摘要和身份，再执行文件内协议与认证回写。短消息仍直接携带 `LAYERSCENE_REQUEST_JSON`。

消息文件含本机回写凭据，属于服务认证记录，完整备份排除任意层级的 `.component-requests`。文件独占创建且保留用于核对原请求，既有文件不覆盖；缺少目录配置或保存失败时不启动队列，并报告 `message-storage-unavailable` 与明确未接收。同步启动异常和进程启动错误报告 `interface-unavailable` 与明确未接收；已启动后的超时或非零退出仍保持未知。网络重传、重开及未知状态继续沿用原请求身份，不依据消息文件重新派发。

| 状态 | 已取得的证据 |
| --- | --- |
| `submitting` | 本地服务已接收请求，消息提交接口仍在执行 |
| `queued` | 消息接口已接收，尚无开始执行的回写 |
| `running` | 绑定聊天使用专用凭据报告开始执行 |
| `completed` | 核对请求、目标聊天、专用凭据及实际回复来源后收到完成回写 |
| `failed` | 明确未接收（例如无法启动消息接口），或聊天回写实际执行失败 |
| `unknown` | 提交是否接收未知，或等待实际回复超时；继续保留原请求 |

页面连接状态与请求状态分别展示。连接中断保留最近已确认的请求状态；“恢复连接”、自动恢复查询与刷新只读取原请求，不重新派发。`lastConfirmedStatus` 保留结果未知之前最后取得的证据，`revision` 防止较旧查询响应回退页面状态。服务重启后记录不存在时保留标签页记录，并说明当前无法查询，不据此重发。

`reasonCode` 为 `busy` 或 `not-loaded` 时，仅展示外部通道或认证回写明确报告的原因。现有 Codex queue 接口的普通接收回执不能分辨忙碌与未加载，故显示 `unverified`（排队原因待核实）。明确拒绝可报告 `target-unreachable` 等原因。通用异常、命令超时或非零退出码不足以证明未接收，按结果待核实处理。

每次请求的消息包含请求标识、绑定聊天 UUID、原文字和专用回写地址与令牌。聊天使用 HTTP POST 回写 JSON：

```json
{
  "requestId": "消息内的原请求标识",
  "targetThreadId": "消息内的原目标聊天 UUID",
  "status": "completed",
  "response": "聊天实际回复的正文",
  "source": {
    "host": "实际宿主",
    "interface": "codex queue + authenticated HTTP callback",
    "responseId": "可追溯的真实回复标识"
  }
}
```

回写请求头使用 `Authorization: Bearer <该请求的专用令牌>` 与 `Content-Type: application/json`。失败使用 `status: failed` 和 `error`。凭据、目标聊天或请求标识不匹配时拒绝回写；完成必须包含非空回复与来源。相同完成回写的网络重试返回已有结果；执行与排队事件不能回退已完成状态，冲突终态返回 409。等待超时形成的 `unknown` 仍接收原请求的合法迟到回复。聊天也可使用 `status: queued` 与 `reasonCode: busy` 或 `not-loaded` 报告已核实的等待原因。

相同请求标识与相同文字重传只读取已有状态；相同标识搭配不同文字被拒绝。网页为每次明确提交生成唯一标识并保留在当前标签页请求记录中，重复点击不会重新提交。点击“新建请求”明确开始另一条请求，允许相同文字分别追踪。选择已有请求记录可恢复其原文字与状态；网络恢复不等于新建请求。

服务只监听 `127.0.0.1`，校验 Host、Origin、页面会话凭据与请求绑定，不提供跨站访问许可。回写令牌不包含在网页可读取的请求状态里，命令输出中的同一令牌会被隐藏。请求记录保存在服务内存中；刷新页面可继续查看，服务重启后显示记录不存在。本票不提供持久化工程存储。

## 验证

运行 `npm test`，测试驱动真实 HTTP 提交与可观察请求状态。外部聊天及队列仅在确定性测试中使用受控替身，不替代真实接入证据。

2026-10-30 请求状态自动化结果：15 项通过；合入集成分支后连同本地工程测试共 21 项通过。覆盖 HTTP 提交与回写、中文与特殊字符、凭据及绑定保护、忙碌与未加载的受控证据、命令超时与明确调用失败、未知结果与合法迟到回复、重复提交、同文新请求、断连与刷新只读恢复，以及乱序事件和查询响应。实际浏览器另已验证恢复连接、刷新保留原请求、迟到回复、同文新请求及记录切换；确定性的忙碌与迟到回复采用受控外部提交依赖，实际宿主接入证据仍采用票01记录。详见 [请求状态验证](request-state-validation.md)。

TDD 证据：第一轮缺少服务模块时报 `ERR_MODULE_NOT_FOUND`，实现后首项通过；第二轮缺少队列适配器时报同类错误，实现后两项通过；第三轮无效 `null` 回写返回 500，而预期为 400，修复结构校验后三项通过。随后补充已有公共行为回归并通过全部六项。

2026-10-30 真实接入通过：页面请求 `a74060e9-d703-4abd-a040-9a43d908b66f` 经队列消息 `01a18c23-c8c2-70c2-ac7c-ffb725fa6262` 进入绑定聊天 `01a18b5e-80fa-7bb1-8a3f-2d5ebe268797` 的处理回合 `01a18c24-cae6-7340-9637-0871d0ccbe21`。宿主 `local`；09:30:07 UTC 专用 HTTP 回写返回 200 与 `completed`，实际浏览器显示“已收到回复”及“叠境已收到本次网页测试。”，提交按钮恢复可用，返回输入后焦点和原文字保留。

受控消息提交依赖的实际浏览器负向验证同时通过：目标不可达原因可见、文字保留、按钮可用，点击“返回输入”可恢复输入焦点。该负向依赖用于验证页面行为；完整证据见 [接入验证](integration-validation.md)。
