# 批量风格与布局创作

在“批量导入界面图片”的导入批次中点击“批量风格与布局创作”。选择成功导入的图项，填写统一风格、布局、功能内容、参考用途、探索范围、每图调用上限与停止条件；单图可以单独覆盖。风格与布局可分别保留或修改，多个参考沿用原有的用途、局部范围及主要参考选择规则。已保存风格从当前工程主动选用。

“保存设置并生成逐图总览”形成冻结总览，展示每图原图、源身份、目标尺寸、实际生效设置、参考、范围、额度和停止条件，以及批次合计额度。“一次确认本总览范围与预算”为每项形成既有视觉稿批准，批次总额度为逐项额度之和，各项不会获得重复的合计额度。

确认后提交各图独立请求，沿用原工程规划聊天、视觉稿调用握手和规划调度。各图的提交、排队、实际开始、完成、失败或未知分别展示。统一设置和覆盖项的后续修改只影响新总览；已有总览、批准和请求保持冻结。存在在途或未知请求时，当前图的新总览需要先核对原调用。

返回保留为视觉稿候选。总览可同时预览原图和各候选，选择明确图项后点击“一次明确选用所选候选”，为对应页面形成既有视觉稿选用和独立结构参考。结果完成本身不形成选用或组件制作批准；后续批量分析使用明确选用的参考。

单项提交失败记录在该项，其余独立项继续。“提交已确认图项 / 核对原请求”仅为尚无原请求的已批准成员提交；已有请求、尝试、已完成及未知项只核对，不重新派发。聊天创建等待沿用项目与聊天的恢复流程。历史批准的调用上限仍由既有视觉稿协议检查；继续探索可先审阅新的明确范围。工程保存、重开和备份保留设置、总览、各项批准、请求、候选及选用。

## 公开边界

所有入口使用编辑器既有本机访问与提交凭据。`createBatchVisualCreation(service,visual)` 提供同名应用方法，复用既有 `visual-input`、批准、请求、回写和选用协议。

| HTTP | 输入与结果 |
| --- | --- |
| `GET /api/projects/:id/batch-visual` | 返回 `{batches}`，含持久设置及每个总览的派生成员状态。 |
| `POST .../batch-visual/settings` | `{batchId,settings,overrides}`，覆盖项按导入 `item.id` 索引。更新草稿设置。 |
| `POST .../batch-visual/review` | `{batchId,itemIds}`，生成冻结总览及 `review.digest`，不产生图片批准。 |
| `POST .../batch-visual/approve` | `{batchId,reviewId,reviewDigest,confirmed:true,authorizationEvidence}`，一次确认总览，各图分别取得既有视觉稿 `approvalId`。 |
| `POST .../batch-visual/advance` | `{batchId,reviewId}`，独立提交或核对成员原请求。 |
| `POST .../batch-visual/select` | `{batchId,reviewId,selections:[{itemId,candidateId}],confirmed:true,confirmationEvidence}`，一次明确选用所选候选，验证候选与图项归属。 |

POST 返回 `{project,batch,review?}`。业务修改串行处理；选用复用单项已有操作锁。设置字段为 `functions,visualRequirements,creationControls,referenceBindings,referenceResolutions,savedStyleId,scope,maxCalls,stopCondition`。`creationControls` 包含 `style,layout,layoutRequirements`，单项覆盖可只指定部分控制，其余继承统一设置。

## 后续批量分析的身份接口

已明确选用各图候选后，可通过“批量分析明确选用的结果”进入[批量组件分析与制作](batch-component-production.md)，继续逐图清单修订、总览一次确认和独立交付。

持久化于 `project.batchVisualCreation.batches`，每项的 `batchId` 对应 `imageImport.batches[].id`。每批保留 `settings,overrides,reviews`。每个总览含 `id,digest,totalMaxCalls,confirmedAt,members`。

成员持久保存：

- `itemId,name` 与 `source:{batchId,itemId,pageId,referenceId,sha256}`，其中 `sha256` 是导入原字节摘要，`referenceId` 是导入 PNG 工作参考。
- `effective,input`：总览逐图生效设置及既有视觉输入冻结快照。
- `approvalId,requestId,submittedAt`：独立批准和原请求。
- `selection`：明确选用后保存的既有视觉稿选用对象，含 `pageId,candidateId,referenceId,inputDigest,confirmedAt`。后续分析使用此 `referenceId`，按对应 `pageId` 处理；`source.referenceId` 继续表示导入原图。

GET 和 POST 的总览成员另外提供 `status,error,execution,targetThreadId,candidates,callsUsed`，从原视觉请求、尝试及候选推导，避免另建调度或调用事实。`execution.startedAt` 和 `execution.endedAt` 沿用实际执行记录；提交时间不代表实际开始。未选用的成员没有 `selection`，后续阶段应让用户明确选择来源及成员范围。

真实验收与受控证据分别记录于任务22证据；受控图片返回不能证明真实图片质量或实际执行重叠。
