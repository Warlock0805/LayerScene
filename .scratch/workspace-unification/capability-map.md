# 工作台能力归属与接入约定

本清单记录六个唯一功能入口、页面管理、顶部工程操作与画布编辑的完整能力归属。01–16 的完成依据见各任务及证据；任务17的受影响回归、最终验收矩阵与产品复验边界见[完整工作流收口验证](evidence/17-workflow-closeout.md)及[最终验收矩阵](evidence/17-final-validation-matrix.md)。

## 能力归属

| 唯一归属 | 现有能力及当前承接位置 | 验证任务 |
| --- | --- | --- |
| 界面创作 | `visual-button` 打开 `visual-drafts`；同一 `visual-creation-mode` 提供整体视觉稿、保留内容探索新布局、保留布局更新所选图片、正式风格创建与原图换风格；来源、风格／布局、参考和预算共用完整创作控件 | 02、10、11 |
| 界面创作 | 页面列表的批量导入打开 `batch-image-import`，导入成员可继续进入 `batch-visual-creation`；保留原文件、多格式逐项反馈、统一参数与逐项覆盖、预算总览和批次结果 | 12 |
| 组件分析 | `reference-button` 使用主工作区绑定图片打开 `reference-planning`；缺图显示主工作区选图指引；保留补充要求、源图标注、卡片、五列表、普通文字归属、历史清单与分析状态 | 03 |
| 组件分析与制作 | 主导航内 `analysis-scope`／`production-scope` 选择“当前界面”或“批量处理”；批量使用 `batch-component-production`，按当前工程存在的界面勾选成员，统一与逐图完整设置保持，已有单张清单可直接制作，删除界面不进入新范围 | 13、18 |
| 组件制作 | `generation-button` 打开 `component-generation`，保留原清单成员、具体原版复用、逐件额度、路线与批准、生成审核、装配观察和布局审核；清单制作审阅在该面板的 `continuous-production-review` 中承接 | 06、13 |
| 组件制作 | 制作面板内 `codex-panel` 承接选中对象修订、候选比较采用与版本恢复；内嵌 `version-sync` 从已有组件的具体版本审阅跨页同步范围，同步前版本定位到同一比较／恢复控件；`production-tools` 提供 `experience-button` | 07、08、09 |
| 风格管理 | `style-button` 打开 `style-versions`；其中 `saved-style-management` 统一保存当前已选视觉方向、查看风格与跨工程明确导入，并将选用交给同一创作界面；正式质量门槛、定稿、版本与整套 UI 规划继续独立保留，正式目标的清单与逐件制作使用共享分析／制作表单 | 05、11 |
| 素材管理 | `assets-button` 打开 `assets-management`；参考 PNG 导入、原图查看、来源、按页面保存的用途／范围／主要关系、独立 PNG／艺术字导入、具体版本库、原合格版本复用、导入素材放置、删除、恢复与永久删除均在该面板承接 | 04、15 |
| 素材管理 | 主工作区的 `page-source-tools` 唯一选择／更换当前界面原图；保留原始文件关联、已有画布单图转参考和原图预览；原图可从画布或图层列表选择为普通图片实例编辑，保存重开与原始来源保持；页面列表统一承接单页与文件夹／多文件导入 | 04、12、20 |
| 任务中心 | `task-recovery-button` 打开 `task-recovery`；原请求核对、已知原返回恢复保存、原任务协调、原预算续作及分析结束等待在中心操作；原任务和结果按请求只读定位到所属功能，分析、视觉及组件制作只显示原进度与证据摘要 | 14、02、03 |
| 页面列表 | 创建、选择、进度、自然排序、删除、恢复、永久删除与批量删除集中在左侧；新建页面只填写名称和目标尺寸 | 12、15 |
| 顶部工程操作 | 工程列表、撤销／恢复、保存、备份与恢复、导出、项目与聊天；首页创建与打开工程，现有备份文件导入继续可用；业务提交前未选Codex项目时统一弹窗，可按名称选择已有项目或在客户端创建后刷新，保存后继续原操作 | 16、21 |
| 画布编辑 | 图层、普通文字与数值、文字效果、位置尺寸、选择、分组、锁定、可见性、拖动、撤销恢复、导出；不把画布直接编辑当作另一套创作表单 | 06、07、16、17 |

## 共享接入约定

- `public/editor/workspace-navigation.js` 的 `workspaceFunctions` 集中定义六类功能、主按钮 ID 和所属面板 ID。新增或迁移面板时更新该表的对应 `panels`；主按钮及功能 ID 保持稳定。
- `createWorkspaceNavigation({getContext})` 读取 `{project,page,source,selectedIds}`。`show(panelId)` 更新当前功能与上下文；`close()` 返回画布状态；`refresh()` 更新目标说明；`buttonFor(panelId)` 返回该功能的主按钮，用于关闭内部工具后恢复到可见入口。
- `public/editor/app.js` 的 `openPanel(id,panel,trigger,options)` 是现有面板打开粘合点，面板实现保留 `open(options)` 和 `close()`。打开过程只定位上下文，业务模块必须在明确提交动作中发起任务。
- `index.html` 的 `function-tools` 为当前功能工具区，其子容器为 `creation-tools`、`analysis-tools`、`production-tools`、`style-tools`、`assets-tools`、`tasks-tools`。只显示当前组；分析与制作范围位于各自主导航，制作经验在制作工具区；创作模式与结果操作在统一创作表单。
- 当前稳定面板：`visual-drafts`、`reference-planning`、`component-generation`、`style-versions`、`assets-management`、`task-recovery`。其他原面板 ID 见 `workspaceFunctions`。工程级面板与页面批量导入不属于六类功能主导航。
- 素材管理由 `initAssetsManagement` 提供 `open/close/render/referenceList/versionList`；参考材料仍读 `referencePlanning.references`，同页用途读 `referencePlanning.pageReferenceUsages[pageId]`，通过 `reference-usage` 明确保存。`place-version` 校验原合格版本，`place-imported-version` 以待审核导入身份建立独立实例；删除恢复接入两份材料列表及既有 `onPurge`／`onBatchDelete` 回调。
- 新增浏览器模块必须同步维护 `src/editor/server.js` 的 `staticFiles` 与 `test-support/editor-page.js` 的真实模块装载顺序，测试新增接口通过实际 HTTP 验证交付。
- `app.js` 中的 `rememberPageView`、`restorePageSelection`、`restorePageView` 按工程 ID 与页面 ID 保存画布视图、选择和比较版本；表单草稿沿原模块的工程／页面存储键保存。面板焦点与滚动沿现有 `panelViews` 保存。不要将这些上下文改为所有工程共享的单值。
- 共享文件的后续改动以最小粘合点为界：各票优先修改所属业务模块；必须修改 `app.js`、`index.html`、`style.css`、`server.js` 或测试装载列表时保留其他票已经合入的模块、容器与映射。

## 验收归属

任务 02 的单项创作由 `visual-drafts` 内部 `visual-source-mode` 统一选择文字／当前图片，来源工具按钮已收口。原图管理继续位于主工作区；创作只消费已保存风格和参考用途。`select-visual` 后保持创作，不调用分析回调；组件分析必须明确提交。单项设置 API 与实际验证见[单项创作证据](evidence/02-single-creation.md)。

- `visualPanel.readSettings()` 返回统一的 `{source,mode,range,input,approval}`；模式包括 `visual-draft`、`scene-redesign`、`scene-appearance` 与正式风格模式；分层模式的固定来源为 `layered-page`，范围为当前页面 `single`。
- `visualPanel.loadSettings(settings)` 与 `open({settings})` 只填当前页面草稿，不保存、不批准、不派发；跨页面及尚未支持的模式／范围明确拒绝。任务 10、11、12 复用同一控件、设置与校验，按对应票接续模式和批量外层。
- `visualPanel.open({savedStyleId})` 只消费已存在的当前工程风格并保留其他创作草稿；风格管理负责明确导入。
- `initScopedReferences({selectionOnly:true})` 保留用途、范围与主参考选择；未显式设置参考绑定时读取 `referencePlanning.pageReferenceUsages[pageId]`，已有草稿和历史输入的显式绑定优先。

任务01的自动验证见[导航与上下文证据](evidence/01-navigation-context.md)。固定 `http://127.0.0.1:4325/` 的实际浏览器、较小窗口、键盘与滚动记录以及最终业务入口映射见[最终验收矩阵](evidence/17-final-validation-matrix.md)。

## 组件分析与清单接口（03 / 06 / 13）

- `initReferencePlanning({root, productionRoot, getProject, getPage, acceptProject, api, conversations, onBack})` 保持单一工程／页面清单编辑器。分析根为 `reference-planning`；制作宿主为组件制作根内的 `continuous-production-review`。
- `open(options)` 只读取当前页面来源、清单、状态与历史。`onReturn` 可恢复批量总览，`requestId` 定位只读历史；历史 `entry`、`referenceIds`、`visualBasis` 不创建第二份来源选择。显式 `instructions` 可填入补充要求，当前图片始终沿 `pageSourceImage` 读取。`autoAnalyze` 不触发任务。
- `openProduction(options)` / `closeProduction()` 为 06 承接现有成员选择、具体素材复用、逐件额度、路线与批准的接口；与分析共享同一清单和草稿键。普通打开与轮询不批准、不制作。原请求只读定位仍由现有制作模块承担。
- `listState()` 返回只读副本：`projectId`、`pageId`、`listDigest`、`componentIds`、`draft`（当前修订）、`dirty`、`analysis`。06 / 13 可读取实际成员与修订状态，不直接操作内部字段或另造表格状态。
- 13 的 `analysis-scope` / `production-scope` 位于各自主导航工具区。范围为 `single` 或导入批次 ID；批次模块 `open({batchId,feature:'analysis'|'production',onReturnToScope})` 只读取对应阶段。`workspaceNavigation.show(panelId,functionId)` 兼容原单参调用，显式功能仅接受既有六类 ID；批次关闭按当前归属恢复主导航焦点。
- 批次统一／逐图分析使用 `planningPanel.open({analysisSettings,onSaveAnalysis,onReturn})`；`analysisSettings` 含 `{mode,intent,instructions,scopeKey,shared,sources}`。完整源步骤在此上下文只通过 `onSaveAnalysis(settings,stillCurrent)` 保存规则；`analysis-settings` HTTP 保存统一规则或逐图覆盖，不派发。实际批次分析唯一由 `batch-component-analyze` 按当次选中范围执行，支持逐图来源及补充核验。草稿按批次范围隔离，清单修订仍保存原清单。补充接口与验证见 [批量分析提交统一](evidence/13-analysis-submission-unification.md)。
- 批次各图显示只读生效来源、方式、要求摘要与统一／覆盖标记。`analysis-settings` 可同时保存 `itemIds`，未提交分析也保留范围；恢复和实际提交优先读工程中的规范规则。分析／制作的本地未提交范围、排序按工程／批次／功能分别保存；范围草稿绑定 `analysisId` / `reviewId`，较新的服务冻结上下文使旧本地范围失效。
- 批次逐图制作使用原 `generationPanel.open({productionSettings,onSaveProduction,onReturn})`。`productionSettings` 为 `{maxCallsPerComponent,componentIds,memberBudgets,stopCondition}` 的适用字段；同一完整制作界面在此上下文保存设置回批次，不执行 `continuous-create`。`onSaveProduction(settings,stillCurrent)` 的第二参检查原页面会话，迟到保存不抢回已切走的界面；实际批准和执行仍沿批次总览及既有连续制作服务。
- 单张范围的 `continuous-adopt` 是唯一开始分析动作；补充核验在默认收起的 `analysis-extra-options` 中选择方式。批次范围的同一控件保存设置，由批次开始动作提交；两种范围共用补充核验说明与实际清单规则。`component-add`、`component-merge-selected`、`continuous-save` 是卡片和五列表共用操作。五列表及 Markdown 导出保留。
- 分析页只显示清单下一步提示；材料维护进入素材管理，原请求操作进入任务中心。制作审核与后续批量总览分别由 06 / 13 接续统一。

## 风格选用接入

- `initStyleVersions` 的 `onUseSavedStyle({savedStyleId})` 导航到 `visualPanel.open({savedStyleId})`，只指定当前工程已有风格，保留页面需求与布局草稿；显式保存输入及后续批准、执行仍分别进行。
- `initSavedStyleManagement` 提供 `open()`、`close()`、`selection()`；返回的风格读模型含 `available`、`rules`、`references`、`source` 及适用的 `importedFrom`。按工程与页面保存管理草稿和查看选择。
- 风格管理沿用 `/saved-styles`、`/save-style`、`/saved-style-sources`、`/import-saved-style`；创作只消费已保存风格。跨工程先只读预览，再明确导入独立图片与来源，导入不更改创作输入或接管源任务。
- 正式风格继续使用 `/style-versions`、`/finalize-style`、`/select-style` 及现有质量、布局和用户定稿门槛。整套规划继续从正式风格进入；任务 11 保留此正式风格流程并接续统一创作模式。

任务 05 的组合行为、红绿循环与待补充产品浏览器项目见 [风格管理证据](evidence/05-style-management.md)。

## 任务状态与恢复接入

- `GET /api/projects/:id/task-recovery` 提供只读任务列表，保留 `stage/requestId/taskId/pageId/interfaceVersionId/targetThreadId`、批准、工作流、实际额度、原因与执行容量；新增 `projectId`、原时间、`actions`、有界 `recovery` 及协调投递状态。读取、刷新和原任务定位不提交业务，也不为恢复创建聊天。
- `actions` 分别声明 `check`、`restoreReturn`、`closeAnalysis`、`coordinate` 和 `continueOriginal`。后续模块只显示对应进度及“在任务中心核对”指引，沿同一任务身份读取，不复制可执行恢复表单。
- 明确核对组件原调用使用 `POST /api/projects/:id/check-generation`，传 `{requestId}`。服务复用原权威核对及必要的原索引补存，返回同一任务总览；该动作不向聊天投递。其他阶段的核对读取原请求状态。
- 已知原返回补存使用 `recover-task-return`，传 `{stage,requestId}`；原协调使用 `recover-generation`，原预算续作使用 `continue-generation`，二者传 `{requestId,targetThreadId,evidence}`，继续使用原身份、工作流、账本与认证。协调信封不授予图片调用，续作仍须服务器即时核对原预算和安全门槛。
- 未知分析的结束等待由任务中心调用 `onCloseAnalysis(projectId,task,onClosed)`，复用 `app.js` 既有确认框与 `close-analysis`。`closurePending` 表示同一结束记录待补存，不能改用图片返回补存；结束不宣称远端取消，迟到返回沿原规则拒绝自动应用。
- `initTaskRecovery` 接收 `acceptProject`，操作返回按面板会话和工程身份保护；`onTask(task)` 仅只读定位原功能。`initComponentGeneration.open/refresh` 仅读取工程及运行依赖，不执行恢复核对。

任务 14 的自动验证及待补充浏览器项目见 [任务中心恢复证据](evidence/14-task-center-recovery.md)。

## 删除与恢复接入（15）

- 用户操作位于各对象类型的列表统一操作区：页面删除／恢复／永久删除，组件删除／恢复／永久删除，参考图删除／恢复／永久删除。条目展示身份与状态；一项和多项均在同一选择器中明确勾选后核对。

- 页面列表和素材管理使用唯一 `createBatchResourceDeletion` 核对器。`open(kind,mode,resourceIds?,refresh?)` 支持 `page/version/reference` 与 `delete/restore/purge`；传入单项 ID 只预选同一列表，不另建立即修改路径。
- 素材管理保留 `onPurge(kind,id,refresh?)` 与 `onBatchDelete(kind,mode,resourceIds?)`，删除和恢复经明确核对后保存。已删除参考图、组件版本集中在 `assets-trash`，各类可单项或批量恢复／永久删除。
- `/preview-resource-batch` 与 `/delete-resource-batch` 承接全部数量范围；成员、revision、previewDigest、operationId 在核对后冻结，排序只改变展示。旧 `resourcePurges` 的 removing 操作继续读取 `/preview-resource-purge` 并提交原 `/purge-resource` input，保持原持久身份。
- 页面删除继续保护至少一页及进行中／待核对任务。参考图可恢复删除保留冻结来源与原文件；永久删除沿既有引用阻塞及历史影响提示核对，不变更原请求。页面／组件撤销沿原历史，参考图使用原恢复契约。清理期间只阻止改变同一页面、组件版本或其实例引用的历史操作。
- 页面导航按钮绑定 `data-page-id`，进度刷新按 ID 更新，不按排序后的位置覆盖标签。

任务 15 的自动验证及待补充浏览器项目见[删除恢复证据](evidence/15-deletion-restoration.md)。

## 批量界面创作接入（12）

- 批量导入继续在页面管理。界面创作 `visual-range` 选择导入图片数量范围，`visual-import-batch` 与 `visual-open-batch` 进入既有批次；批次只负责成员、统一设置／逐项覆盖摘要、冻结总览与明确选用。
- 统一设置和逐图覆盖共用 `visualPanel.open({settings,onSettings,onReturn,settingsKey,settingsLabel})` 的完整控件；`onSettings` 接收原 `readSettings()` 格式并保存所属批次，成功返回、失败保留草稿。编辑键带工程／页面／批次／成员，不覆盖单项草稿；本票仅接入已导入图片范围。
- `visualPanel.open({results:true,candidateId,onReturn})` 只定位该页面已有候选；恢复输入、预算内修订和明确选用继续沿单项契约。批次结果状态读取同一页面选择，导航及查看不自动分析。
- `/batch-visual/settings` 接受完整单项的尺寸及 `detailTarget`，通过 `visual.validateInput` 与保存共用校验，不保存单项输入、不批准或派发；原 `/review`、`/approve`、`/advance`、`/select` 及冻结范围继续保留。
- `initBatchVisualCreation` 保留 `open({batchId})`、`close()` 与装配回调 `onEditSettings(options)`／`onResult(options)`。组件分析与制作从各自主导航的“处理范围”选择“当前界面”或“批量处理”，批量成员按当前工程界面勾选；来源采用当前界面图片或明确选用结果。界面创作继续保留导入批次来源与既有任务身份。

任务 12 的自动验证和待补充实际浏览器项目见 [批量导入与创作验证](evidence/12-batch-import-creation.md)。

### 批量共享尺寸与返回焦点

共享完整设置会话可传 `dimensionPolicy: 'source' | 'explicit'`：原共享设置未指定宽高时使用 `source`，界面显示“沿用各图原尺寸”，应用不输出明确宽高；`explicit` 提供统一尺寸输入，单图覆盖仍优先。服务从各导入成员的原图尺寸准备默认输入。该选项不改变单项范围及已有预算契约。批次 `open({batchId})` 在加载和渲染完成后聚焦可见返回动作，设置应用与取消均等待返回完成。

## 风格创作与可扩展模式接入（11 / 10）

- `visual-creation-mode` 是完整创作表单的唯一模式选择。内置 `visual-draft`、`style-new-page`、`style-restyle`；后两者使用当前绑定原图、同一尺寸／功能／风格／布局／参考控件，并由明确标为“保存需求并建立独立新页面”的动作调用原 `style-page-start`／`restyle-page-start`。打开、选风格、切换模式只定位草稿。
- `visualPanel.registerCreationMode({id,label,save(settings),saveLabel?,description?,configure?})` 为 10 的模式接入口。`save` 只在用户点击统一保存动作时收到完整 `readSettings()`；`open({mode})`／`loadSettings({mode,...})` 只定位模式和共享设置。`configure` 可更新模式专属说明与条件，不提交业务。新增模式不创建第二套来源、预算或候选表单。
- 批量 `onSettings` 会话仍固定 `visual-draft`，保持 `dimensionPolicy`、完整设置与返回焦点契约；正式风格独立新页不暗中纳入导入批次。
- 已保存风格仍由 `visual-saved-style` 作为视觉方向消费；正式风格由 `visual-formal-style` 选择具体版本并经原服务即时检查材料与质量条件。提前保存风格不会开放正式组件复用门槛。
- 正式风格新页的整体视觉探索继续在同一 `visual-draft` 设置、范围预算、候选比较与选用控件执行，批准沿 `style-page-explore` 冻结，明确选用沿 `style-page-use-visual` 保存；选用不触发分析或制作。
- `initReferencePlanning` 同时承载普通图片与正式风格目标的完整清单和制作设置。正式目标通过 `stylePageDraft(project,pageId)` 读取 `stylePages.creations[].plan` 的同一实际状态，保留源图标注、组件卡片、五列、普通文字、增加／拆分／合并／删除与保存。`componentOrigins` 只追踪本次重编号前的实际成员；变更行须重新明确复用或新制作。
- `/plan` 按 `pageId/baseDigest` 保存正式目标实际清单；`continuous-state`／`continuous-reuse`／`continuous-create` 在同一入口适配正式门槛。补充核验通过原认证 `style-page-analysis` 冻结 `previousDraft` 和摘要，应用前核对实际清单及目标；保存修订使当前旧确认失效，历史快照和原批准保留，相同状态保存保持有效确认。
- `initStylePages({unified:true,productionRoot})` 与 `initRestylePages` 仅补充当前模式的完整预览、逐项内容对应、正式风格／清单确认、装配与布局审核；逐件成员、具体合格版本、逐件预算和停止条件均由共同 `continuous-production-review` 承载。新增预算和批次采用同一次保存，失败只撤销本次新增记录；原批准、已有任务和并行编辑保持。
- `planningPanel.open(options)` 原样转发完整设置／来源／返回上下文；`requestId` 只读定位和 `analysisSettings/onSaveAnalysis` 批量设置会话沿共同模块。`generationPanel` 同样保留 `productionSettings/onSaveProduction/onReturn`、对象候选与制作经验上下文。

## 组件制作、复用与装配接入（06）

- `continuous-production-review` 通过 03 的 `openProduction()`、`closeProduction()` 和 `listState()` 承接同一清单状态；实际成员、具体合格版本、逐件额度、合计预算、原路线与停止条件统一由 `continuous-create` 明确执行。查看、轮询和重开保持原批准、批次、请求与预算。
- `initComponentGeneration` 承接当前页面与界面版本的制作记录、依赖检查、候选原图和审核证据；`open({taskId,requestId})` 仅读取定位原任务。新增 `observe()` 消费已接收快照，状态变化时更新可见记录，相同状态保留当前输入。
- `initSceneAssembly({onState})` 在接收快照后通知制作记录；正常装配仅显示当前清单的批次，任务中心的只读定位沿原请求显示历史批次。保留暂停后续提交、布局采用与人工布局审核；原服务继续保护具体版本、普通文字归属、当前页面摘要和人工编辑。
- `app.js` 保持 `singleGenerationPanel.open()` → `planningPanel.openProduction()` 的打开顺序，再打开装配状态；唯一可见返回导航仍为“组件制作”。实际依赖与质量门槛由随工具交付的工作流和既有领域服务执行。

任务 06 的红绿、124 项相关回归、实际工作流专项与待补充浏览器项目见 [组件制作、复用与装配验证](evidence/06-component-production-assembly.md)。

## 选中对象修订与组件候选接入（07 / 10）

- `codex-panel` 位于 `component-generation` 内，承接选中实例的来源、具体素材版本、普通文字／布局修改、局部制作审阅、原位置比较、明确采用及恢复。右侧属性区保留直接文字和布局编辑；整体外观结果仅通过 `onCandidate({pageId,instanceId,candidateId})` 定位同一对象区。
- `generationPanel.open({pageId,instanceId,candidateId,mode,requirements})` 先核对当前页面并选择该页已有实例，再交给 `codexPanel.open()`；不存在的对象或其他页面明确拒绝。`candidateId` 只聚焦原候选的比较按钮，不预览、采用、恢复、批准或派发。
- `mode` 仅接受 `edit`／`image`，`requirements` 仅填修订草稿；二者使旧审阅失效，仍须明确提交修改建议，或重新审阅并确认新增图片范围。`open()`、查看、轮询及导航不会授权新图片调用。批量或整体外观调用方不能借该接口跳过新修订审批。
- `codexPanel.readSettings()` 返回当前 `{projectId,pageId,instanceId,mode,requirements,maxCalls,stopCondition}`；`close()` 保存当前页面草稿并结束画布比较。已有聊天身份、会话令牌与原请求回写保持原契约。
- 采用保存受阻时保留同一候选重试；恢复保存受阻时保留原 `operationId`、目标与版本，轮询及同标签页重开不新造恢复身份。真实目标冲突仍需重新比较，不自动套用旧范围。候选刷新仅恢复原候选区内的可见焦点，不抢修订输入或其他区域焦点。

任务 07 的红绿、实际链路、合并回归及待主代理浏览器项目见[组件修订与候选验证](evidence/07-component-revision-candidates.md)。

## 制作经验接入（09）

- 组件制作工具区的 `experience-button` 是制作经验的唯一查看与管理入口，打开稳定面板 `production-experience`。`initProductionExperience` 保留 `open()`／`close()`，不批准制作、不创建聊天或图片对照任务。
- `GET /api/projects/:id/production-experience` 的既有 `targets` 增加 `matching: {state,candidates}`；候选仅含 `experienceId/version/reason`。匹配复用实际制作的 `freezeProductionExperience`，读取当前已保存清单、风格、组件类型和路线；`awaiting-specification` 表示效果规格尚待实际单件初始化确认，`unavailable` 表示缺少原图依据。GET 不持久化准备记录，也不改写历史冻结快照。
- 当前清单匹配与实际任务采用分开展示。每项经验显示启用状态、当前选用版本、待验证或匹配原因；实际任务继续显示原 `productionExperience.candidates/applications` 及冻结版本。来源、适用边界、审核与验证记录沿原经验和独立证据图片契约查看。
- 反馈、明确验证、启停、回退及跨工程风格经验更新沿既有 `/feedback`、`/verify`、`/control`、`/acquire`。未验证候选、禁用经验、异风格或不匹配规格不作为可靠经验采用；管理仅影响后续新任务。
- 表单草稿按工程／页面存储，异步读取及控制按面板会话隔离。迟到返回不覆盖另页状态、草稿或操作。`app.js` 保留最近同工程同页面的 `generationPanel.open(options)` 上下文，经验面板“返回组件制作”恢复该上下文；Escape 返回画布并聚焦唯一制作导航。

任务 09 的红绿、回归结果与待补充实际浏览器项目见 [制作经验验证](evidence/09-production-experience.md)。

## 重新设计与分层界面外观模式（10）

- `scene-redesign`、`scene-appearance` 通过 `visualPanel.registerCreationMode()` 接入同一 `visual-drafts`。来源、目标尺寸、冻结内容、风格、布局、用途参考、范围、总预算及停止条件沿用共同控件；保存动作位于当前模式的实际范围之后。`creation-tools` 中对应旧工具按钮和旧通用表单已归并。
- `configure({active,root,settings})` 仅更新可见条件与当前页面会话，可读取已有状态；`layout`、`content()`、`maxBudget()` 固定分层模式的语义约束，`saveContainer()` 安排共同保存按钮，`showExecution()` 沿用同一视觉稿候选区，`poll:false` 由外观范围原轮询承担状态读取。模式切换不保存、不创建页面、不批准、不派发。
- 重新设计保存完整 `creationSettings`，明确确认后才建立同一持续界面身份的设计版本。原页、普通文字、原素材和原批准保留。整屏候选在共同结果区比较；选用先定位本模式内容与新布局核对，明确确认后只保存视觉依据，分析和组件制作由各自唯一入口提交。
- 整体外观保留当前尺寸、全部布局、普通文字内容／样式与未选实例，仅处理明确勾选的图片。共同总预算须等于逐件新增额度之和；已保存范围冷重开恢复共同设置、勾选和逐件额度，修改设置后须重新审阅。参考与已保存风格进入冻结的局部修订要求及参考文件清单。
- `createComponentGeneration.proposeRevision(id,input,{supplementalReferences})` 第三个参数只供已完成参考校验的服务内部调用；HTTP 两参数入口保持原契约。选中实例原图继续作为首要来源，参考摘要在原批准与请求准备阶段核对。
- `scene-visuals` 的结果卡片只读；`onCandidate({pageId,instanceId,candidateId})` 继续定位组件制作内唯一比较、采用与恢复操作。设计版本的原页再核对、清单内容对应、完整分层门槛、原内容恢复及稳定操作标识继续沿原领域服务。
- 已合入 root 稳定提交 `9248a72`；123 项组合验证及视觉提交／HTTP回写专项见[任务10证据](evidence/10-redesign-appearance.md)。实际浏览器布局、焦点与键盘验收由 root 在 `http://127.0.0.1:4325/` 完成。

### 设计模式的阶段前置与反馈

- `redesignPanel.openStage('analysis'|'production',readOnly)` 仅装配当前设计版本的必要核对，原任务只读时不开放阶段动作。清单内容对应在 `redesign-analysis`，最终采用在 `redesign-production`；创作区保留主导航提示。
- `redesignPanel.observeStage()` 随工程快照更新当前宿主，`observeAssembly(state)` 消费既有装配面板的权威状态。候选查看在当前设计版本只定位结果；原页核对和恢复在适用版本详情中处理。
- 外观模式 `feedback()`、`defaultScope()` 和共同 `refreshModeFeedback()` 输出实际所选成员、总预算及待确认／未制作状态。`focusAfterSave()` 仅提供安全焦点目标；共同保存守卫核对会话及用户是否移焦后才交接。

## 最终操作位置与阶段边界（17）

| 操作 | 唯一位置与实际含义 | 合法定位与恢复 |
| --- | --- | --- |
| 文字／当前图片创作、重新设计、分层外观、正式风格新页／换风格 | `visual-creation-mode` 选择共同表单模式，保存、范围审阅及明确确认分别保留；批量外层只增加成员、统一／覆盖和总览 | 主导航、任务只读定位及原候选输入恢复均回同一表单；不隐式分析或制作 |
| 整屏候选比较、修订与选用 | 单项在 `visual-drafts` 明确选用；批次完整本图界面只保存待选，由 `batch-visual-select` 一次明确选用各图 | `visual-back` 在批次上下文标为“返回批量总览”；沿原批次批准、请求与剩余额度，不借单项其他批准 |
| 当前图片分析／补充核验 | 单张 `continuous-adopt` 明确分析；批次共同表单保存统一／逐图设置，`batch-component-analyze` 提交本次明确成员 | 当前原图、明确视觉结果与逐图覆盖保持各自来源；规范 `analysisSettings` 与未提交成员可冷重开 |
| 清单新增、合并、修订与保存 | 共同 `component-add`／`component-merge-selected`／`continuous-save`；卡片、五列表、标注与普通文字共用状态 | 正式风格目标沿实际 `stylePages.creations[].plan` 适配，保留内容、预览、风格确认和质量门槛 |
| 制作成员、具体合格版本、逐件预算、路线与停止条件 | `continuous-production-review`；单张明确执行，批次逐图保存设置后由总览审阅确认 | 正式目标也使用同一完整表单；已有批准与实际2／3次单件额度保持，布局审核独立 |
| 组件候选比较／采用／恢复、指定范围同步 | 制作内 `codex-panel` 与 `version-sync`，同步先预览实际影响范围 | 外观结果和任务只定位同一对象区；保留原位置、尺寸、文字、其他实例、原版与恢复身份 |
| 原任务恢复、继续及结束等待 | `task-recovery` 按原请求身份操作 | 历史与结果只读定位；核对、补存、原协调、原剩余预算续作分别表达 |
| 材料用途、导入与放置、删除恢复 | `assets-management`；页面原图在主工作区，单图／多图页面导入在页面列表 | 参考卡默认名称与页面归属，完整UUID／SHA-256在高级来源；原字段与原字节保持 |
| 页面／素材单项与批量删除、恢复、永久删除 | 各列表统一操作区 → 同一 `createBatchResourceDeletion` 核对器 | 同一冻结范围与操作身份；引用、摘要、修订、至少一页及中断保护保持 |
| 制作经验、风格管理、整套规划 | 各自主导航的唯一管理位置 | 经验返回原制作上下文；提前保存方向与正式风格版本分别保持原门槛 |
| 保存、撤销／恢复、完整备份／恢复、页面交付、项目与聊天 | 顶部统一操作；无工程时备份导入仍可达 | 完整备份建立独立可编辑副本；交付保留具体版本PNG、独立文字与布局；导出和备份异步完成仅恢复同会话且用户未移焦的原动作焦点 |

六主导航固定在独立滚动页面／图层工具区之前。图层选择与清空立即刷新顶部已选数量。无批次装配动作从初始及每次读取前保持禁用，直到权威批次状态允许；缺图原因由当前来源区统一说明，实际失败仍显示原错误。
