# 上传界面转换风格

从顶部“上传界面转换风格”或正式风格库进入。上传 PNG 原图作为结构参考，选择具体正式风格版本作为外观参考，填写独立新页面名称、固定尺寸、需保留的功能组织和完整文案。普通文字与艺术字分别记录；没有对应文字时可以留空。输入原图、原页面和正式版本保持可追溯。

保存需求后，按冻结的结构原图、正式参考与具体合格组件进行零图片调用规划。实际清单返回后，将每项原图功能对应到图片组件，将普通文字对应到内容完全一致的独立文字项，将艺术字对应到已明确承载该文案的图片组件，并填写实际位置、边界与内容依据。关键歧义及待明确组件须先修订。

后续使用共用正式风格页面流程：查看完整预览、分别确认内容与正式风格、确认清单、创建批次、装配以及实际全屏审核。全部图片均可复用时，使用原 PNG 与独立文字形成组装预览，新增素材调用为 0。新增素材继续按既有整体视觉、组件清单、路线及预算分别批准。

整体视觉探索冻结原结构图的身份、SHA-256、像素尺寸、路径及结构角色。实际图片参数同时携带原结构图和正式风格原图，提示词明确结构图约束功能、内容、组织与已确认布局，正式风格约束配色、造型、材质和外观。准备请求及领取调用前分别读取并核对原结构图；原图、角色或尺寸记录损坏时停止领取，保留输入及原预算。

“返回原页面”与“查看新页面”可在已保存的两个页面之间继续编辑。失败反馈保留原图、合格素材和当前成果；继续原任务时沿用原分析身份。内容对应绑定当前清单摘要，清单变化后重新核对。

## 应用接口

`createRestylePages(service, { planning, stylePages })` 只管理结构与内容约束，复用 `createStylePages` 的规划、正式风格、预览及装配能力。共用协调器注册 `guardCreation: guardRestyleContent`，所有直接或上传转换入口均执行相同内容门禁。

- `start(projectId, { operationId, sourcePageId, name, width, height, structureReferenceId, styleVersionId, instructions, restyleContent: { functions, ordinaryTexts, artworkTexts } })`：三个内容字段均为字符串数组，功能至少一项；原图必须为 `role: structure`。传入共用协调器时冻结 `mode: restyle` 与规范内容。
- `confirmContent(projectId, { creationId, planDigest, actor: 'user', evidence, matches })`：每个冻结内容项须有唯一对应。项标识为 `functions-1`、`ordinaryTexts-1` 或 `artworkTexts-1`；普通文字使用 `textIndex`，功能和艺术字使用 `componentId`，每项包含 `evidence`。
- `inspect(projectId, creationId)`：读取已有上传转换任务。预览与制作继续使用共用协调器；HTTP 上传转换路由以 `restyle-page-` 开头。

## 验证边界

公共应用、临时 HTTP 和真实编辑器模块验证输入角色、内容对应、确认门禁、独立页面、迟到保护、失败返回及重开。外部聊天与原 skill 使用明确的受控依赖；实际图片内容、风格质量和固定产品地址的样本验收由主代理另行留证。
