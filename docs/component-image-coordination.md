# 单图组件协调协议

新组件请求使用 `component-image-coordination-v1`。一张已批准源图、该图权威清单及修订、持续界面版本与原批次共同确定一个图片任务。图片任务保存在 `project.componentImageCoordination.images`，原逐件请求与原 `C01` skill 契约保存在原位置；逐件及总预算只由本制作执行期的批准和skill账本消费；独立后继的新增批准、执行期和预算与前驱分别记录。

## 任务包与原成员映射

`GET /api/projects/:projectId/image-coordination` 返回图片任务列表；末尾加 `/:imageCoordinationId` 返回本图状态。使用编辑器本机认证。查询不授予执行权或图片许可。`taskPackage.path` 是最小本图任务包，先核对其 `sha256` 再读取；包内有源图与摘要、权威清单与摘要、revision、原批准及完整确认引用、逐件请求和内部 `C01` 映射、冻结内置工作流及原 owner/runId。包不包含其他源图内容或 callback 凭据。成员的后续原请求准备完成时发布新的不可覆盖包，历史包保留。

已有跨图完整确认时，在首次 claim 前调用：

```text
POST /api/projects/:projectId/image-coordination/confirmation
{imageCoordinationId,confirmation:{path:完整原回执绝对路径,sha256:原文件SHA256,
 listingPath:回执entries内本图component_list_path原值,revision:本图修订}}
```

服务核验完整 v2 回执及批次范围指纹、本图当前文件和五列成员，不缩减原回执。相同绑定幂等；持锁后不能改变绑定。执行边界重新核对原回执和本图文件；其他独立图的成员修订不拖停当前图。

## 主聊天派发与图片协调者写入

1. 原请求到达后，工程主聊天读取图片任务。尚无 owner 时，用 `collaboration.spawn_agent`、`fork_turns="none"` 创建一个只处理本图的协调者。传任务包路径与摘要、必要治理规则、冻结内置 `workflow.skillFile`、本图必要参考及本件限定 callback。callback 仅可操作原请求；不传工程通用编辑凭据。
2. 主聊天保存同一次真实委派返回，用原 callback 与 Bearer 回写 `status:"running"`，`result={operation:"execution-claim",taskId:context.id,coordinatorThreadId:targetThreadId,executorId:真实图片协调者ID,forkTurns:"none",delegation:{tool:"collaboration.spawn_agent",toolResult:同一次完整结构化返回,evidence:实际委派依据}}`。只有直接回执 `application.executionGranted:true` 领取本件执行权，图片调用仍须原 `advance`。
3. 图片协调者实际开始后，用同一 callback 回写 `execution-start`，携带 `taskId,coordinatorThreadId,executorId,imageCoordinationId,evidence`。后续所有事务及完成回写的 `result` 均携带这四个身份字段。图级 owner/runId 持续关联本图各原逐件任务；主聊天持锁期间只查询状态、转交下件及核对交付，不代写图级账本。
4. 同图下一件仍是原批次预留的原 requestId。将下件限定 callback 和最新任务包用 `collaboration.followup_task` 交给同一图片协调者，沿用原真实 delegation 再领取该件并登记开始。不能按组件重新 spawn。前件保存、审核并入库，或具有无未知调用的真实缺件终态后才能进入下一件。未知调用、保存受阻及未审核候选不允许越过。

同一 owner 不能用于其他图片任务。重复 claim 不再授予执行权；服务重启保留原 owner、委派及原事务。历史 `component-execution-v1` 请求继续使用自身冻结协议，不自动改写。

## 原事务循环

每步用原 callback，`status:"running"`，`result={taskId,coordinatorThreadId,executorId,imageCoordinationId,operationId:唯一安全ID,operation,arguments}`。

| operation | 当前动作与输入 |
| --- | --- |
| `reference` | 实际查看原图后传 `{box:[left,top,right,bottom]}`，取得本件原局部。 |
| `initialize` | 实际查看局部，传完整原 `identity` 与需要时的 `fallback`；普通文字逐条排除。沿 `docs/component-generation.md` 冻结规格、原批准及单件分配，不重建已初始化契约。 |
| `advance` | `{ready:{executor:本图owner,storage_verified:true}}`。仅本次直接 `application.dispatchGranted:true` 且 `application.work` 存在才取得该 attempt 的一次图片许可。重复/未知响应不重发。 |
| `image-started` | 实际调用前登记 `{attempt_id,executor:work.executor,evidence:实际工具开始依据}`；成功后只调用一次完整 `work.toolArguments`。direct/solid 由本图 owner 执行。 |
| `accept-return` | 同次对象立即 `generatedImage(result)`；将完整原对象保存到 `work.rawResultPath`。传 `{component_id:"C01",phase,attempt_id,result_json_path,expected_result_fingerprint,expected_image_sha256,forwarded:true}`。接收器保存工具明确返回的原 PNG，不猜共享目录。 |
| `return-blocked` | `{attempt_id,phase,code,evidence}`；code 为 `blocked_save_failed`、`blocked_save_path_unavailable` 或 `blocked_ownership_uncertain`。原 attempt 保持在途，只补存同一对象；这不是质量失败。 |
| `commit-reviewed` / `reject-reviewed` | 实际单件观察后沿原审核 schema 提交；内容七项与透明深浅底、孔洞边缘均绑定原 identity/candidate SHA。程序不补造 pass。direct 合格后停止该件生成。 |

原完整对象指纹采用 UTF-8、键排序、紧凑分隔符、非 ASCII 原文的 SHA-256；另算原 PNG 字节 SHA-256。收到原对象的上下文负责首次保全，路径与摘要只是交接。保存失败不生成替代图片。`accept-return` 在原回执恢复时可保全同次结果；未知回写不授予新许可。

合格后回写 `status:"completed"`，保留实际 `response` 及 `source={host,interface,responseId}`，`result={taskId,coordinatorThreadId,executorId,imageCoordinationId}`。服务重新核对原 skill 合格交付，再入原版本；布局观察沿既有 `assemblyObservation`，整屏审核独立处理。错误页面、版本变更、重复返回及人工编辑继续受到原服务保护。

实际质量失败且原 `advance` 已达到批准上限时，保留原缺件终态，向该原请求回写 `status:"failed",error:实际质量及达到上限原因`，结束该件等待，再由同一 owner 接续下一件。该失败不创建合格版本；未知、保存失败或未审核不能使用此步骤跳过。

每次 alpha 使用全新 `fork_turns="none"` 专用执行者，只传允许的合格中间图、完整冻结参数、attempt、一次许可和独立保存位置；图级 owner 持原锁并接收回执。实际委派绑定、最小包、原返回短回执和批准阶段上限见[透明回退隔离协议](component-alpha-isolation.md)。

## 收尾与扩展边界

全部原成员达到确定终态后，服务一次生成 `receipt`，核对合格原 PNG 摘要并记录原版本、request/task/attempt、原返回路径与摘要、数量和缺件。父级读取同一短回执；不再次进行单件模型审核。`workflowEnded`、`allQualified`、`qualifiedCount` 和 `missing` 分别表达。`actualCalls:null` 表示本地账本不能认证外部工具调用总数，真实宿主工具证据另行核对。

图片任务只负责本图顺序、写入归属与交付映射；跨图系列依赖和共享宿主容量由批次调度负责。恢复原 owner、显式接管和隔离 alpha 沿各自协议扩展，不能借新图片任务重新初始化旧件、回补原额度或重发未知调用。

## 独立后继的执行归属

已审direct失败且原批准耗尽的组件，可按明确新增批准建立[独立后继回退](component-fallback-successor.md)。新图片任务拥有独立contract、epoch、request/task与owner/run，并引用前驱；原图片任务、attempt、审核、完整返回、预算和已结束回执保持原历史。后继执行权来自其新请求的唯一领取，前驱owner身份不自动取得后继执行权。

准备窗口内可沿同批准、同requestId和原图片成员身份补存；已登记、派发或未知后继续核对原后继请求，不新建任务重发。同一前驱只有一个活跃后继，每次alpha仍按[隔离协议](component-alpha-isolation.md)创建全新专用执行者。后继合格版本经补缺关联入库；原批次暂停时延后画布应用，原失败缺件回执继续表示当时结果。

## 原 owner 恢复核对

任务中心的一次继续使用 `docs/current-session.md` 的恢复协议。原主聊天收到 `context.recoveryProbe` 时只实际核对原执行者，不领取图片许可、创建替代 owner 或修改图级账本。

实际 `collaboration.list_agents` 后，用原限定 callback 认证回写：

```text
{requestId:context.originalRequestId,targetThreadId:原主聊天,status:"running",
 result:{operation:"execution-reconcile",taskId:context.taskId,
 coordinatorThreadId:原主聊天,executorId:recoveryProbe.original.executorId,
 imageCoordinationId:recoveryProbe.original.imageCoordinationId,
 runId:recoveryProbe.original.runId,
 proof:{operationId:recoveryProbe.operationId,digest:recoveryProbe.digest,
 tool:"collaboration.list_agents",toolResult:同一次完整真实工具返回}}}
```

服务以原生调用记录核验工具返回，客户端提交的对象本身不证明存活。回执的 `requestStatus` 保留原业务状态；`dispatchGranted:false` 始终不授予图片调用。原 owner 仍运行时等待其原事件。只有当前直接响应的 `application.ownerContinuation` 存在时，才能向其精确 `target` 调用一次 `collaboration.followup_task`，沿原任务包、限定 callback、原批准与冻结工作流接续。

原生工具未列出原 owner、原 owner 已释放或原调用仍未知时，保留具体阻塞和已有素材。已保全当前候选可按[一次继续协议](current-session.md#离开视图与一次继续)单独恢复原候选审核；同身份过期锁只能由已核验的原 owner 沿直接授权使用既有官方恢复。更换入口、重开服务、继续核对和接续通知均不产生新契约或新额度。

## 普通文字分类排除

已冻结图片描述明确排除“标题”“说明”等类别时，可在对应 `ordinaryTexts` 项增加：

```text
exclusion={protocol:"ordinary-text-exclusion-v1",sourceReferenceId,sourceSha256,
 componentIds:[实际排除本条文字的图片成员],category:"标题"或"说明"或"普通文字"或"文字"或"文案",
 evidence:本图实际观察与独立文字归属依据}
```

文字仍须完整 `content`、正确 `classification` 及 `owner:"独立文字层"`。服务核验本图来源与摘要，且所列每个成员的同一排除语句明确包含该类别；空成员、错源、缺证据和未排除类别均拒绝。五列表原文保持。旧逐字明确排除规则继续有效。

编辑器在文案、分类、归属均未改变时保留该条排除协议和原来源证据，使直接制作及其他清单修订沿用有效观察。调整其中任一字段后，旧分类排除观察不随新值提交；保存时按当前普通文字重新核验。

载入旧版表单缓存时，编辑器仅从同工程、同页面、当前清单 digest 对应的缓存键恢复。普通文字数量及对应位置的文案、分类、归属一致时，从当前已保存清单补齐该条缺失的排除协议和其他元数据；缓存已有字段、实际文字修改、其他组件草稿、预算与停止条件保持。其他 digest 的缓存保留在原命名空间。

多图完整确认接续、系列顺序、跨图复用和共享宿主容量见[多图批次与系列调度](component-batch-scheduling.md)。

## 原批次零新增调用接续

已提交草稿的组件接续若全部沿用原批次，服务按原操作、页面、冻结清单和成员范围关联原批次，并登记原成员请求。质量失败与合格分别显示各自原终态；重复开始和服务重开仍沿用同一提交意图，不创建图片任务或额度。

全部成员均选用具体合格版本时，可没有聊天请求。服务核验原合格素材后保存 `pending-component-result-v1` 本地复用回执，界面显示“原素材本地复用已保存”。该回执只标识原操作与批次，不形成执行账本。

历史 `submitted` 草稿可通过原 `GET /api/projects/:projectId/pending-drafts/:draftId` 核对并恢复缺失的原请求索引。只有提交意图而无明确成功提交记录的草稿保持 `unknown`，现有批次不能作为重投或推定成功的依据。
