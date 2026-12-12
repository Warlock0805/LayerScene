# 批量图片导入

从工程首页或工程的「更多 → 导入界面图片」进入本机选材。关闭批次预览可回到发起处，并可从「工程任务」重开已登记的批次。可多选文件或通过文件夹入口确认范围。浏览器文件夹导入使用实际选择的文件列表，本机目录和聊天附件在批次总览勾选纳入项，子目录按明确选择处理。单次批次最多 500 项，每张图片不超过 25 MB。浏览器选图会逐张核对文件大小、原图尺寸和内容摘要。图片逐项上传，合法单图不会因多选后合计超过一次请求的容量而被拒绝。PNG、JPG/JPEG、WebP 均以原字节保留。JPEG/WebP 通过工具统一管理的 Python/Pillow 生成 PNG 工作副本。

每张新图建立独立界面，名称取文件名去掉扩展名。整张界面原图可在对应画布和导入记录中查看。组件库显示可复用的组件和独立素材。需要往现有界面添加图片时，可从该画布上方点「添加图片图层」。选好批量图片后，在「导入尺寸」里可让画布沿用每张原图的宽高，或为整批输入统一画布尺寸。图层可保留原始大小、等比适合对应画布，或采用统一图层宽高。设计画幅和图层宽高须为 1 至 8192 像素的整数。图片解码和整屏 PNG 合成还受 3200 万像素限制。例如 7680 × 4320 可用作设计画幅，原图解码和整屏 PNG 合成前需缩小尺寸。选择尺寸设置后，导入图层从画布左上角放置，原图字节及像素保留。批量生图默认使用界面的画布尺寸。失败项重试沿用本批尺寸设置。

导入按原始文件的 SHA-256 与业务状态共同判断重复。同图不同业务状态可独立建立界面，同图同状态可复用已登记界面。改文件名或换目录也能识别，同名但内容不同的图片分别导入。同一批按清单顺序提交，相同内容和业务状态只保留第一张成功导入的图片。当前工程中，之前批次导入且界面仍存在的图片，以及从工作区单张导入或更换的当前界面原图，都会参与比对。删除对应界面后，可开启新批次重新导入。已有界面和原图继续保留。

导入结果按成功、失败和「已跳过重复」分别统计。在对应批次下，可查看跳过项的文件名、来源路径，以及它与本批第几项重复，或此前已导入到哪个界面。跳过项只有结果记录，其余文件继续导入。成功项可预览原图并打开对应界面，继续创作或批量生图；坏图可在原项重新选择文件重试。换文件重试成功后，原始选择保留在批次清单，导入结果显示实际文件名。

在「管理素材与参考」中可以查看界面原图的原始文件与所属界面。通过本机绝对路径登记的素材目录可从原图卡片进入「核对素材目录」，重新定位后逐项比较原文件与新位置的摘要。组件库按具体版本列出使用界面和引用次数。

## 公开入口

以下入口均遵循编辑器已有的本机访问、工程身份和提交凭据要求。`ProjectService` 提供同名业务方法，内部按工程操作锁串行提交；调用方不应持同一锁再调用这些方法。

| HTTP | 业务方法 | 输入与结果 |
| --- | --- | --- |
| `POST /api/projects/:id/image-import-batches` | `startImageImport(id,input)` | 输入 `operationId`、`sourceKind: files或folder`、`entries: [{id,name,relativePath,size,businessState?}]`，可附 `placement`；返回 `{project,batch}`。 |
| `GET /api/projects/:id/image-import-batches` | `imageImportState(id)` | 返回 `{batches}`，包含逐项状态及来源。 |
| `POST /api/projects/:id/image-import-items` | `uploadImageImportItem(id,input)` | 输入 `batchId,itemId,base64`，单独上传原字节，选用其他文件重试时可传 `replacementName`，浏览器无法读取时可传 `readError`。返回 `{project,batch,item}`。 |
| `GET /api/projects/:id/image-import-source/:batchId?itemId=...` | `imageImportSource(id,batchId,itemId)` | 校验文件与摘要后读取原字节，按 PNG/JPEG/WebP 返回。 |
| `GET /api/projects/:id/image-import-decoder` | 统一运行依赖检查 | 返回 JPEG/WebP 解码准备状态。 |
| `POST /api/projects/:id/image-import-decoder` | 统一运行依赖准备 | 已可用时复用；缺依赖时在工具运行目录准备固定版本 Pillow，不依赖组件规则完整性或个人 skill 安装。 |

## 身份与持久化

工程保存 `imageImport.batches`。批次包含服务生成的 `id`、调用方 `operationId`、冻结导入清单 `input`、来源类别、建立时间及 `items`。`input.placement` 包含图层方式 `mode`（`original`、`fit` 或 `custom`）、可选统一 `canvasSize`，以及自定义图层方式下的 `width` 与 `height`。项目内相同 `operationId` 只接受完全相同清单；新导入使用新 `operationId`。

单项以清单中的 `id` 标识，状态为 `pending`、`failed`、`imported` 或 `skipped-duplicate`。失败项带 `error`，可在原项重新选择文件。成功项和跳过项接受原 SHA-256 的幂等重传，返回原结果。导入不同字节或在原界面删除后重新导入，使用新批次。

跳过项保存收到的原始 `sha256` 及 `duplicateOf`。后者记录 `relativePath`、`pageId` 和当时的界面名称 `pageName`。匹配到导入批次时还记录 `batchId` 和 `itemId`，匹配到单张导入的原图时记录 `referenceId`。跳过项不建立页面、原图文件或 PNG 工作副本。

成功项保存以下字段：

- `pageId`：独立界面版本 ID，持续界面身份由工程既有规则分配。
- `referenceId`：PNG 结构参考 ID，可直接供后续视觉输入或组件分析使用。
- `source`：原名称、浏览器相对路径、工程内文件、SHA-256、字节数、MIME、宽高。
- `working`：工程内 PNG 文件、SHA-256、宽高及 `sourceSha256`。

原文件和工作副本使用独立 UUID 文件名并存于 `references/`。`referencePlanning.references` 中对应参考图的 `source` 同时保存 `batchId,itemId` 和原文件身份。后续输入通过现有参考图公开边界取得工作 PNG；恢复副本应按工程内 `file` 解析路径，不借用原工程的绝对路径。

批次清单先落盘，图片逐项上传、校验并保存。坏图、未知格式和单项读取失败记录在本项，其余项继续。图片文件或工程记录保存失败时，该项不发布成功界面；存储恢复后可使用同一批次和单项身份重试。网络返回未知时先查询原批次，或重传相同原字节。批次及引用文件通过现有工程备份恢复保留。

## 批量创作接入

后续批量视觉创作与组件制作以 `batch.id + item.id` 作为来源身份，读取成功项的 `pageId`、`referenceId` 和 `source.sha256`，在各自工作流中保存统一设置、单项覆盖、确认快照及原请求身份。导入状态与制作状态分别记录；导入本身不形成图片调用批准。单项参考图可以复用现有 `visual-input` 或 `continuous-analysis` 边界，继续遵守界面版本归属、批准与预算约束。
