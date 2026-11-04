# 多参考用途与局部范围验证

## 受控证据

测试入口：`test/editor/scoped-references.test.js`。使用公开编辑器脚本与 HTTP 工程服务，独立临时工程、动态测试端口及受控 Codex/图片返回；测试不启动产品服务，不发送真实聊天，不调用真实图片。

- 三张图片分别约束布局、整体风格和底部领取按钮；冻结请求包含正确图片绝对路径、范围、用途、说明和摘要，保存重开关联一致。
- 整体风格参考独立满足保留风格的依据；同用途、同范围的多参考先要求用户选择主要依据。冲突未解或图片损坏时保持上次已保存输入并不派发。
- 真实面板脚本支持添加参考用途、查看对应图片、编辑范围和说明、处理必要优先选择、保存及返回后的草稿恢复。
- 临时工程中真实制造 `project.json` 写入失败，接口返回保存失败；内存和重开均保留上次已保存输入，无后续请求。
- 受控候选生成后修改当前参考，再恢复旧候选，图片、范围、主参考选择和冻结请求均恢复或保持原记录，未增加调用。

验证命令：`node --test test/editor/visual-drafts.test.js test/editor/saved-styles.test.js test/editor/scoped-references.test.js`；合入集成 `d706f2c` 后 29/29 通过，其中本票 6 项。相关 JavaScript 语法检查及保留 CRLF 的差异检查通过。

## 主代理真实验收入口

产品地址：`http://127.0.0.1:4325/`。使用用户已批准的奖励弹窗工程和最后一次局部修改额度，结合票 06 一起验收。

1. 打开目标界面，进入“截图修改”或“文字生成”的“1 · 页面需求”。在“参考图片与用途”中确认可查看实际已上传的两张来源图片；需要补图时用“补充参考 PNG”。
2. 点击“添加参考用途”；图片选择实际来源，设置“局部组件”，范围填写“底部领取按钮”，说明填写本次已有授权范围内的实际按钮特征。另一张可指定“布局”及“整个界面”；不同用途无需额外优先选择。若同用途同范围有两张图，按页面列出的选择确认主要参考。
3. 配合票 06 的 `detailTarget` 指定实际按钮区域或文字目标，保存创作需求。核对 `visualDrafts.input.referenceBindings` 每条的图片预览、用途、范围和说明，以及必要的 `referenceResolutions`。
4. 在现有批准范围内确认最后一次局部修改；提交前核对冻结 `context.input.referenceBindings`、`context.input.detailTarget`、`parameters.prompt` 与 `referenced_image_paths` 的图片关联。只沿用主代理统一管理的真实调用。
5. 实际图片返回后，对照两张原图查看按钮特征应用范围和区域外保留要求；保存、重开、恢复旧候选，再返回创作步骤，确认参考卡片、用途、范围及主参考选择恢复。查看和恢复不追加调用。

编辑器节点：`visual-reference-add`、`visual-reference-upload`、`visual-reference-image-1`、`visual-reference-purpose-1`、`visual-reference-scope-1`、`visual-reference-notes-1`、`visual-reference-conflict-0`（仅冲突时出现）、`visual-save-input`、`visual-restore-input`。

票 05 字段为 `referenceBindings` / `referenceResolutions`；票 06 字段为 `detailTarget`。参考绑定服务自动保存 `reference` 原文件快照，客户端不需要填写内部执行字段。

## 状态

受控行为通过；真实页面与图片遵守范围的结果由主代理联验后记录。本票保持待验收，未关闭。
