# 批量风格与布局创作

在「界面设计 → 创作数量范围」选择「批量选择界面」，直接在下方按名称勾选要处理的界面。单张导入和不同批次导入的界面可一起选择，缺少原图的界面会显示准备提示。选好后，在列表下方的「图片与创作要求」里选择处理方式、按需补充要求，再点击生图。结果返回各自的画布。已有导入批次也可从「历史导入批次」或导入结果打开。

在「图片与创作要求」可以直接选用当前工程已保存的风格并查看预览。选用后直接生图会把同一风格版本的参考图和配色、造型及材质说明用于各个勾选的界面。补充要求可以留空。选中的风格随批量草稿保留，并同步到高级批量设置的统一风格。

一键生图的「每个界面最多生图次数（含首张）」默认是 5，可设为 1 至 20，随批量草稿保存。页面会显示所选界面的合计上限。每个界面独立计数。独立审核发现明确阻断项时，叠境用该界面的上一张候选自动修订。审核通过即停止，并把通过的图放入对应画布。次数用完仍未通过时保留最后一张候选，可打开查看审核结论。

## 管理批量任务

在左侧工作区「任务」旁点「批量任务」。这里按时间显示当前工程的批量生图任务，包含等待主聊天检查、等待提交、执行、取消和完成状态，以及返回、入画布和已用次数。「查看详情」打开所选批次的逐图记录。

「取消批次」结束该批的后续派发和自动修订。已经入画布的图继续保留。已经获得生图许可的调用继续收尾，迟到返回可在原批次里查看候选。「取消并修改」取消原批并加载它的勾选范围、创作要求和次数供编辑，确认生图后才建立新批次。已结束的批次可选「修改后新建」沿用原设置。

## 分步生图

「选用全局风格」和单张生图显示同一列表。批量总览为每个界面记录所选规则和参考图版本，确认后的批次沿原版本执行。[全局风格库](saved-styles.md)

需要预先核对总览、选择代表界面、手动分配预算或单独设置某个界面时，点击「切换到分步生图」。布局、全局风格和创作要求共用同一套表单，回到一键生图时会保留这些输入。默认使用各界面的画布尺寸。分步模式中可以编辑尺寸、参考和预算，也可以为单个界面设置覆盖。多个参考沿用原有的用途、局部范围及主要参考选择规则。

“保存设置并生成逐图总览”形成冻结总览，展示每图原图、源身份、目标尺寸、实际生效设置、参考、范围、额度和停止条件，以及批次合计额度。“一次确认本总览范围与预算”为每项形成既有视觉稿批准，批次总额度为逐项额度之和，各项不会获得重复的合计额度。

确认后提交各图独立请求，沿用原工程规划聊天、视觉稿调用握手和规划调度。各图的提交、排队、实际开始、完成、失败或未知分别展示。统一设置和覆盖项的后续修改只影响新总览；已有总览、批准和请求保持冻结。存在在途或未知请求时，当前图的新总览需要先核对原调用。

分步生图的返回保留为视觉稿候选。总览可同时预览原图和各候选，选择明确图项后点击“一次明确选用所选候选”，为对应页面形成既有视觉稿选用和独立结构参考。后续批量分析使用明确选用的参考。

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
| `GET .../batch-visual/management` | 返回当前工程各次总览的状态、分项数量、实际用量与可用管理操作。 |
| `POST .../batch-visual/cancel` | `{batchId,reviewId,confirmed:true}`，记录取消时间并停止原批次的后续派发。重复确认沿用同一条取消记录。 |

POST 返回 `{project,batch,review?}`。业务修改串行处理；选用复用单项已有操作锁。设置字段为 `functions,visualRequirements,creationControls,referenceBindings,referenceResolutions,savedStyleId,scope,maxCalls,stopCondition`。`creationControls` 包含 `style,layout,layoutRequirements`，单项覆盖可只指定部分控制，其余继承统一设置。

## 后续批量分析的身份接口

已明确选用各图候选后，可通过“批量分析明确选用的结果”进入[批量组件分析与制作](batch-component-production.md)，继续逐图清单修订、总览一次确认和独立交付。

持久化于 `project.batchVisualCreation.batches`。按当前界面选择时，`batchId` 为 `current-pages`，成员身份为所选界面的 `pageId`，总览冻结该界面的原图。历史导入批次继续使用原 `imageImport.batches[].id` 和导入项标识。每批保留 `settings,overrides,reviews`。每个总览含 `id,digest,totalMaxCalls,confirmedAt,members`。

成员持久保存：

- `itemId,name` 与 `source:{batchId,itemId,pageId,referenceId,sha256}`，其中 `sha256` 是导入原字节摘要，`referenceId` 是导入 PNG 工作参考。
- `effective,input`：总览逐图生效设置及既有视觉输入冻结快照。
- `approvalId,requestId,submittedAt`：独立批准和原请求。
- `selection`：明确选用后保存的既有视觉稿选用对象，含 `pageId,candidateId,referenceId,inputDigest,confirmedAt`。后续分析使用此 `referenceId`，按对应 `pageId` 处理；`source.referenceId` 继续表示导入原图。

GET 和 POST 的总览成员另外提供 `status,error,execution,targetThreadId,candidates,callsUsed`，从视觉请求、尝试及候选推导。一键生图复用同一逐图批准下的自动修订请求，准备修订时提供 `repairPending`。`execution.startedAt` 和 `execution.endedAt` 沿用实际执行记录；提交时间不代表实际开始。未选用的成员没有 `selection`，后续阶段应让用户明确选择来源及成员范围。

真实验收与受控证据分别记录于任务22证据；受控图片返回不能证明真实图片质量或实际执行重叠。
