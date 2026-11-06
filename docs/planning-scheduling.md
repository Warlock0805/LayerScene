# 界面视觉与分析的执行调度

生产编辑器在 `http://127.0.0.1:4325/` 运行，界面设计聊天接收视觉请求，组件制作聊天接收组件与普通文字分析请求。`routing:true` 默认启用 `planning-execution-v1`；独立协议测试可显式设置 `executionScheduling:true`。启用前已持久登记的请求延续原契约，不追加执行或图片许可。

## 职责聊天与临时执行者

原生 `codex queue --thread … --message …` 只提供消息提交。相同聊天的多个提交会先后处理，队列接收不证明执行重叠。

带顶层 `executionContract` 的信封由接收任务的原职责聊天短时协调：创建 `fork_turns="none"` 临时执行者，传递本次冻结信封及必要治理和文档路径，然后结束协调回合。执行者继续运行，原职责聊天可以处理下一信封。临时执行者保留原 `requestId`、`targetThreadId`、`conversation`、工程、页面、持续界面及版本身份；其执行标识单独记录在 `execution.executorId`。它不构成新的用户职责聊天，也不启动另一 Codex 环境。

协调者须核对本机真实可用执行槽，最多同时安排两个视觉或分析任务。没有临时执行工具时，向原回写地址报告零容量并保持排队。图片调用仍遵守原视觉批准、预算及 `claim-dispatch` 门禁。

## 认证回写

全部操作向原信封 `callback.url` 发送 JSON，使用 `Authorization: Bearer <callback.token>`。凭据仅用于该本机回写地址和本任务临时执行者，不进入公开工程或输出。

外层固定为 `{requestId,targetThreadId,status:"running",result}`，以下 `result` 为执行协议：

| 操作 | 字段 | 行为 |
| --- | --- | --- |
| `execution-wait` | `coordinatorThreadId`、`capacity:0`、`evidence` | 当前任务尚未领取名额时记录真实受限原因，保持 `queued`。 |
| `execution-claim` | `executorId`、`coordinatorThreadId`、`capacity:1或2`、`evidence` | 服务跨视觉与分析检查宿主容量，同页面已有在途执行时等待。仅本次直接响应 `application.executionGranted===true` 授予名额。 |
| `execution-start` | 原 `executorId`、`coordinatorThreadId`、实际开始依据 `evidence` | 名额属于同一执行者时记录 `startedAt`，请求才成为 `running`。 |

名额领取会记录 `reservedAt`，请求仍显示排队。执行者开始处理冻结输入时回写开始，然后继续实际分析或原视觉流程。视觉的执行名额不授权图片，仍需原 `claim-dispatch` 的唯一直接许可。

明确 `execution-queued` 且 `executionGranted:false` 表示尚未领取，可以等待容量后申请同一任务。`already-claimed`、超时或回执未知均不授权再次开始。领取响应未知时保留原任务并报告 `unknown`，核对原执行者与原记录，不能以补发来猜测结果。

同一执行者完成后用原业务协议回写 `completed` 或明确的 `failed`，服务记录 `endedAt` 及原来源证据。原结果摘要、候选保存与迟到归属校验保持有效。`unknown` 继续占名额；用户关闭分析等待只结束页面等待，不证明宿主任务结束，也不释放未知执行名额。执行核对与后续恢复沿原任务办理。

## 状态与证据

工程的 `visualDrafts.requests`、`referencePlanning.requests` 保存请求及执行记录；认证请求存储保留相同记录，服务重开后恢复容量保护。界面列表自动刷新在途状态，视觉历史和分析历史展示预留、实际开始、结束时间及排队原因。进度更新保留正在编辑的其他界面草稿与画布节点。

`createdAt` 是提交记录时间，`queuedAt` 是队列或执行排队时间，`execution.reservedAt` 是执行名额领取时间，`execution.startedAt` 是执行者报告实际开始被服务接收的时间，`execution.endedAt` 是完成或明确失败被服务接收的时间。名额预留、队列回执和人为等待都不构成真实工作重叠证据。

## 主代理的真实验收

1. 保存当前已打开工程，在相同产品地址更新服务。使用已有隔离验收工程和既定职责聊天，不新增 Codex 环境。
2. 在两个独立界面分别提交组件分析。确认两个信封均进入本工程组件制作聊天，协调者各创建真实临时执行者并及时结束协调回合。此项图片调用为零。
3. 核对每个实际执行者的原始委派回执、实际看图/分析工作和原认证回写，保存原聊天、执行者、请求、页面及版本对应关系。记录各自真实工作开始和结束；须有重叠，不能只比较信封提交或服务预留时间。
4. 在一次已批准视觉任务实际执行期间，让另一界面的分析真实开始并完成，分别保存原图片调用和实际分析证据。联合验收只使用剩余已批准图片额度，成功即停。
5. 期间切换界面，修改其他页面文字草稿、查看状态并返回，核对草稿和画布保留。视觉返回归原候选，分析返回归原页面及版本。
6. 受限时记录真实容量、排队原因与未通过项。只有同类与异阶段的实际工作均重叠，并通过页面链路核对，才关闭任务14。

受控 HTTP 测试只验证协议、容量门禁、时间记录、去重、持久化及界面状态维护，不能替代上述实际宿主与页面验收。
