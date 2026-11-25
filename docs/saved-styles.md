# 已保存风格

在「界面设计」的「生图结果」点击「保存为风格」，即可把当前已入画布或已通过逐项审核的视觉稿带入「保存风格」页。名称优先使用创作要求里的明确风格名或题材，也可沿用所选风格或从整体风格参考图名称提取。修订未注明新风格时沿用上一版的风格依据，手动修改的名称会保留。配色、造型、材质和效果优先沿用本次明确填写的对应规则或所选已保存风格的规则，其余以本次视觉稿为依据生成可编辑的通用说明。附加风格参考可看缩略图，点击缩略图可查看原图，勾选后随风格保存。点击「保存当前视觉方向」即可完成。

左侧「风格」打开风格管理，可在「保存风格」「已保存风格」「跨工程选用」「正式风格」之间切换。从左侧入口也可保存当前已明确选定的视觉稿。保存后可在其他界面的「页面需求」选用该风格，预览图片及说明，再填写新界面的功能、布局与本次视觉要求。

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

- `POST /api/projects/:id/save-style`：提交 `operationId`、`pageId`、`candidateId`、`name`、`rules`、可选 `referenceIds`。从结果直接保存时传入 `fromResult: true`，服务端核对指定图的页面归属、审核或入画布记录，不更改页面的视觉稿选定记录。额外参考必须为风格参考。返回 `{style, project}`。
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
