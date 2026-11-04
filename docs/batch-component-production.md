# 批量组件分析与制作

在“批量导入图片”的导入批次中选择“批量组件分析与制作”，或从“批量风格与布局创作”进入“批量分析明确选用的结果”。流程分为来源与分析、清单与设置、总览与进度三步。

来源可选择直接分析导入原图，或分析已经明确选用的转换结果。原图分析绑定导入 PNG 工作参考及其实际摘要，原始 JPG、WebP 文件另行保留。分析转换结果绑定原选用记录中的候选、参考及输入版本。切换分析来源保留当前视觉选用与已有画布；分析不授予图片制作许可。

分析要求可统一设置，也可在每张图的详情中单独修改。各图沿用既有规划聊天、原请求身份和共享实际执行容量。原分析在途或结果未知时先核对原请求，其他独立图可以继续。

清单就绪后可逐图打开源图标注、修订组件卡片与普通文字，选择项目中具体已合格原素材并记录适用依据，然后返回批量总览。已有素材预览展示实际原版本。新成员可统一设置调用上限，或逐件修改；背景单图与透明 PNG 沿用各自既有路线限制。

制作总览冻结各图来源、清单修订、普通文字、实际新增成员、具体版本复用、已完成成员和原批准范围。总览分别展示逐件路线、上限、停止条件、每图新增上限、批次新增合计及原范围已分配上限。一次确认自动保存实际点击依据，各图通过原连续制作协议取得独立批准与装配批次；确认与实际推进分开。全复用的新增上限为 0。

清单、页面或复用选择变化时，仅相应图项需要重新审阅。重复确认、重传或工程重开保留原批准和请求；未知结果不自动重投。合格素材保留在原版本，迟到旧清单交付不替换当前画布。单项失败、歧义或观察待补充只暂停对应范围。原制作聊天、透明优先路线、真实审核、额度内修正、同系列串行和共享容量继续生效。

总览可打开原任务恢复状态，也可打开各图的独立素材与布局交付，然后返回批量总览。独立 PNG、背景单图、可编辑文字、分层布局和整屏布局审核沿用既有装配与导出协议。工程保存、备份及恢复保留批次归属和来源。

## 公开边界

`createBatchComponentProduction(service,continuous)` 组织批次，不建立另一套图片调用或调度账本。编辑器 HTTP 使用现有本机访问与提交凭据。

| HTTP | 输入与结果 |
| --- | --- |
| `GET /api/projects/:id/batch-components` | 返回工程及持久批次，逐图派生原分析、当前清单和装配状态。 |
| `POST .../batch-components/analyze` | `{batchId,mode:"original"或"selected",itemIds,instructions?,overrides?,visualReviewId?}`，覆盖项按导入成员 ID 索引，包含可选 `instructions`。 |
| `POST .../batch-components/settings` | `{batchId,settings,overrides?}`，统一设置 `maxCallsPerComponent,stopCondition`；逐图覆盖可含 `componentIds,memberBudgets` 和停止条件。 |
| `POST .../batch-components/review` | `{batchId,analysisId?,itemIds?}`，冻结总览，返回 `review.id,digest,totalMaxCalls,originalAllocatedMaxCalls,members`。 |
| `POST .../batch-components/approve` | `{batchId,reviewId,reviewDigest,confirmed:true}`，逐图冻结原批准和装配成员，实际确认依据自动记录。 |
| `POST .../batch-components/advance` | `{batchId,reviewId}`，沿各图原装配批次提交或核对，不重新建立未知与完成成员。 |

POST 返回 `{project,batch,review?}`。数据保存于 `project.batchComponentProduction.batches`。分析成员保存原导入批次、图项、页面、实际参考与摘要、原始文件摘要及转换选用快照；制作总览保存该分析归属、冻结范围、原装配批次及独立错误。

`continuousCreation.analyses` 中的批量来源记录还保存分析时的视觉选用身份。该视觉选用仍适用时，组件清单与制作跟随明确分析源；后续视觉选用变化后，历史版本守卫继续保护原请求和当前画布。

验证范围和真实页面待验项见[票23业务证据](../.scratch/workflow-alignment/evidence/23-batch-component-validation.md)。
