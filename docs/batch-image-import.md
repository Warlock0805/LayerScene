# 批量图片导入

工程内“批量导入界面图片”支持多选文件或选择文件夹。文件夹范围来自浏览器明确交付的文件列表，包含所选目录的子目录；服务不读取用户提供的本机目录路径。单次批次最多 500 项，每张图片不超过 25 MB。PNG、JPG/JPEG、WebP 均以原字节保留；JPEG/WebP 通过工具统一管理的 Python/Pillow 生成 PNG 工作副本。

每个成功项建立独立界面，名称取文件名去掉扩展名，画布尺寸取源图像素尺寸。相同文件名和相同图片仍可作为不同独立项导入。导入后的界面用于继续创作，原图在批次总览预览；组件与图层通过后续分析、制作及装配建立。

## 公开入口

以下入口均遵循编辑器已有的本机访问、工程身份和提交凭据要求。`ProjectService` 提供同名业务方法，内部按工程操作锁串行提交；调用方不应持同一锁再调用这些方法。

| HTTP | 业务方法 | 输入与结果 |
| --- | --- | --- |
| `POST /api/projects/:id/image-import-batches` | `startImageImport(id,input)` | 输入 `operationId`、`sourceKind: files或folder`、`entries: [{id,name,relativePath,size}]`；返回 `{project,batch}`。 |
| `GET /api/projects/:id/image-import-batches` | `imageImportState(id)` | 返回 `{batches}`，包含逐项状态及来源。 |
| `POST /api/projects/:id/image-import-items` | `uploadImageImportItem(id,input)` | 输入 `batchId,itemId,base64`，单独上传原字节；浏览器无法读取时可传 `readError`。返回 `{project,batch,item}`。 |
| `GET /api/projects/:id/image-import-source/:batchId?itemId=...` | `imageImportSource(id,batchId,itemId)` | 校验文件与摘要后读取原字节，按 PNG/JPEG/WebP 返回。 |
| `GET /api/projects/:id/image-import-decoder` | 统一运行依赖检查 | 返回 JPEG/WebP 解码准备状态。 |
| `POST /api/projects/:id/image-import-decoder` | 统一运行依赖准备 | 已可用时复用；缺依赖时在工具运行目录准备固定版本 Pillow，不依赖组件规则完整性或个人 skill 安装。 |

## 身份与持久化

工程保存 `imageImport.batches`。批次包含服务生成的 `id`、调用方 `operationId`、冻结导入清单 `input`、来源类别、建立时间及 `items`。项目内相同 `operationId` 只接受完全相同清单；新导入使用新 `operationId`。

单项以清单中的 `id` 标识，状态为 `pending`、`failed` 或 `imported`。失败项带 `error`，可重新选择该项文件重试；成功项重传仅接受原摘要，不重复建立界面，替换为另一张图时建立新导入。不同项即使名称与字节相同，也有独立原文件、参考图和界面身份。

成功项保存以下字段：

- `pageId`：独立界面版本 ID，持续界面身份由工程既有规则分配。
- `referenceId`：PNG 结构参考 ID，可直接供后续视觉输入或组件分析使用。
- `source`：原名称、浏览器相对路径、工程内文件、SHA-256、字节数、MIME、宽高。
- `working`：工程内 PNG 文件、SHA-256、宽高及 `sourceSha256`。

原文件和工作副本使用独立 UUID 文件名并存于 `references/`。`referencePlanning.references` 中对应参考图的 `source` 同时保存 `batchId,itemId` 和原文件身份。后续输入通过现有参考图公开边界取得工作 PNG；恢复副本应按工程内 `file` 解析路径，不借用原工程的绝对路径。

批次清单先落盘，图片逐项上传、校验并保存。坏图、未知格式和单项读取失败记录在本项，其余项继续。图片文件或工程记录保存失败时，该项不发布成功界面；存储恢复后可使用同一批次和单项身份重试。网络返回未知时先查询原批次，或重传相同原字节。批次及引用文件通过现有工程备份恢复保留。

## 批量创作接入

后续批量视觉创作与组件制作以 `batch.id + item.id` 作为来源身份，读取成功项的 `pageId`、`referenceId` 和 `source.sha256`，在各自工作流中保存统一设置、单项覆盖、确认快照及原请求身份。导入状态与制作状态分别记录；导入本身不形成图片调用批准。单项参考图可以复用现有 `visual-input` 或 `continuous-analysis` 边界，继续遵守界面版本归属、批准与预算约束。
