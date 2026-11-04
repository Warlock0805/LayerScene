# 已保存风格

在视觉稿“结果与版本”步骤查看并选择候选，填写名称、配色、造型和材质，按需勾选附加风格参考，点击“采用所看版本并保存风格”。预览显示本次实际采用的界面图。保存后可在其他界面的“页面需求”步骤选用该风格，预览图片及说明，再填写新界面的功能、布局与本次视觉要求。

已保存风格用于表达确定的视觉方向，组件制作前即可保存。正式风格版本继续由组件合格、布局完成和用户确认定稿形成。顶部正式风格入口沿用其审核与定稿流程。

## 持久化与来源

`project.json.savedStyles` 包含 `styles` 和幂等 `operations`。每个风格记录：

- `id`、`number`、`name`、`status: saved`、创建时间及冻结 `digest`。
- `rules`：`palette`、`shape`、`material` 与可选 `effects`。
- `source`：工程、界面、持续界面身份、具体候选版本、原调用、原请求、输入摘要及选定原图摘要。
- `references`：选定界面图、用户选用的风格参考，以及原视觉请求已冻结采用的风格图片。每张图保留独立 ID、名称、摘要、尺寸、工程相对 `file` 和原来源。
- `previewReferenceId`：作为预览的选定界面图。

图片按原字节独立保存至 `references/saved-styles/<styleId>/`。读取依据当前工程目录和相对文件位置解析，检查普通文件路径、PNG、摘要和尺寸。来源工程和原图路径只作追溯依据；本风格读取使用自己的图片。

画布撤销保留已保存风格及其操作事实。保存操作重试沿用 `operationId`，同内容返回原记录，异内容拒绝复用标识。失败时保留表单内容，修订后可再次保存；依赖异常显示恢复提示。

## 工程接口

- `POST /api/projects/:id/save-style`：提交 `operationId`、`pageId`、已选 `candidateId`、`name`、`rules`、可选 `referenceIds`；额外参考必须是用户明确选用的风格参考。返回 `{style, project}`。
- `GET /api/projects/:id/saved-styles`：返回 `{styles}`，逐个提供 `available` 与 `warnings`。
- `GET /api/projects/:id/saved-style-image/:styleId?referenceId=:referenceId`：读取风格图片。
- `POST /api/projects/:id/visual-input`：通过 `savedStyleId` 主动选用，保存当前风格的完整冻结记录。

`src/editor/saved-styles.js` 的 `savedStyleArtifacts(service, id, styleId)` 返回经核对的 `{style, references}`。`style` 保持可持久化的相对图片记录，`references` 为当前工程可读取的绝对执行路径。跨工程扩展应将必要图片独立复制到目标工程，保留来源，不改写原版本和原请求。

实际视觉请求同时携带这些图片、配色造型材质说明及新界面自己的功能内容。风格图仅约束外观，目标界面的内容和布局由本次需求确定。准备与领取实际调用时分别核对风格版本和图片，损坏依赖阻止执行权领取。

## 跨工程选用

在“页面需求”展开“从其他工程选用风格”，点击“浏览其他工程风格”。列表显示当前服务管理的其他工程名称、风格名称与版本；选择后可查看图片、配色、造型和材质。来源读取已保存的工程快照，不打开来源工程，也不改写其编辑会话、草稿或历史。

点击“选用此风格到当前工程”才取得当前工程中的独立风格及图片，并更新当前风格选择。本次功能内容、布局和其他表单输入保留，随后点击“保存创作需求”，将所选风格冻结到当前界面的新请求。当前风格预览显示来源工程和原风格版本。

采用记录的 `importedFrom` 保存来源工程 ID 与名称、原风格 ID、编号和 `digest`；转用已导入风格时通过 `upstream` 保留上游。图片保留原始 `source`，各自记录来源风格版本和原图片 ID。图片仍位于当前工程的 `references/saved-styles/<styleId>/`，工程备份包含这些独立图片和来源关系。来源工程移动或不可用后，已采用风格仍从当前工程读取，新请求使用本地执行路径。

来源风格或图片不可读、预览后版本变化、目标工程保存失败时，原风格选择及创作需求保持，可恢复依赖或刷新列表后重试。操作标识对同一内容幂等，重试不会重复建立风格；重复使用成功记录不再依赖来源工程。

- `GET /api/projects/:id/saved-style-sources`：浏览其他工程的持久风格及可用性，附 `sourceProject`。
- `GET /api/projects/:id/saved-style-source-image/:styleId?sourceProjectId=:sourceProjectId&referenceId=:referenceId`：只读预览来源风格图片。
- `POST /api/projects/:id/import-saved-style`：提交 `operationId`、`sourceProjectId`、`styleId` 和预览的 `styleDigest`，返回当前工程独立的 `{style, project}`。该操作取得风格；使用该风格的界面需求继续由 `visual-input.savedStyleId` 明确保存。
