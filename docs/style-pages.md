# 沿用项目风格创建页面

从顶部、当前界面创作范围或正式风格库选择“沿用项目风格创建页面”。填写新页名称、固定尺寸、完整功能及文案数值、布局要求和具体正式版本。保存需求只建立独立目标，原页面的选择、布局和正式绑定保留；空目标不是完成结果。

## 规划、预览与确认

“规划新页”由工程的组件制作聊天接收，使用认证回写及持久请求身份，不调用图片模型。首次缺少该职责时可审阅后“准备聊天并开始”，绑定保存后执行原分析。请求冻结目标页、正式版本及规则、真实风格参考、工程中可复用具体版本的绝对原图路径和原规格。可复用候选在实际选用时重新核对原图摘要与原skill合格交付，并逐项判断造型、功能、固定内容、颜色、材质和状态。名称相同不自动复用。

已完成的消息请求不等于可用规划。主流程分别显示拒收、冲突及其具体原因，并给出明确修订入口；原消息桥终态保持。

清单按图片组件标记“复用具体合格版本”“新增”“待明确”，普通文字和数值另列为独立可编辑层。全复用时，“查看完整组装预览”复用编辑器现有浏览器绘制能力，以真实原始PNG和独立文字形成完整画面，新增图片调用为0。该预览记录为 `browser-composite`，保持待用户查看状态，不写入模型原返回或单件审核记录。实际核对完整内容及正式风格的造型、配色、材质并填写依据后，分别确认视觉预览和组件清单。

包含新增美术时，缺件合成预览不能代替整体视觉稿。展开独立视觉探索，明确范围、调用上限及停止条件，进入原视觉稿面板。请求实际参数携带正式参考原图，仍须原认证的一次性调用领取、完整原返回保存和实际选稿。返回同风格入口“沿用已选择的实际视觉稿”，按新原图重新规划，再逐项确认内容、风格及清单。整体视觉探索预算与组件制作预算各自保存。

## 制作与装配

全复用批次仅引用已确认具体版本，新增上限须为0，不借用原页生产批准，不建立新图片任务。混合批次仅将 `new` 成员纳入新增透明优先范围及预算；复用成员不接受生产批准或调用分配，待明确成员继续定位并保留。新增组件通过原组件协调、原skill实际审核及合格交付后入库。

“装配并查看可编辑新页面”沿用公共工程装配接口，创建独立图片实例与普通文字。`sourceBBox` 为视觉依据原像素中的观察框，`placement` 是交付原PNG在目标画布的显示框，两者分别保存。全复用预览采用目标画布像素作为源图坐标；实际模型视觉稿采用原图尺寸。可以先装配合格部分，再装配后来取得的合格成员。已放置成员的人工移动、文字修改及撤销不由后件或重复装配反做。

逐件合格与整屏布局确认分别记录。实际检查内容、风格与布局后，“确认新页面布局、内容与风格”才完成本页。内容缺失、风格不符、缺件、未知、失败或预算不足保留已有成果和原素材，可返回画布、原页面或原任务继续核对。修改需求可保存为新的独立目标；原目标及其历史保留。

## 公共接口

`createStylePages(service,{planning,visual,guardCreation?})` 提供 `start / inspect / analyze / preview / storePreview / confirmVisual / confirmPlan / explore / useGeneratedVisual / create / assemble / review`。HTTP前缀为 `/api/projects/:id/style-page-`，操作名使用 `start / analysis / preview / store-preview / confirm-visual / confirm-plan / explore / use-visual / create / assemble / review`；读取为 `GET ...style-page-state/:creationId`。写请求沿用本机来源、会话凭据与写令牌。

- `start`：稳定 `operationId`、`sourcePageId`、`name/width/height/content/instructions/styleVersionId`。同操作同输入重传返回原目标，异输入拒绝。状态保存在 `project.stylePages.creations`，独立于画布撤销保留。
- `analysis`：`{creationId}`。业务身份由冻结需求及所选实际视觉依据确定，先保存原请求再投递，重开或未知只沿用原请求。已确定失败或已完成但被拒收/冲突时，可以明确点击“修订本次规划 · 0次图片调用”，对同一creation/page与冻结范围建立一条新分析；传入稳定 `revisionId`，可附 `baseRequestId` 冻结原请求。同一修订标识重传或重开沿用原新请求，不额外排队；普通analysis始终续当前原记录，处理中或未知禁止修订。已有有效plan不能被该入口替换，旧终态、拒收原因与全部历史保留。`context.analysisRevision` 保存修订身份、前请求和前输入摘要，新分析inputDigest独立。新视觉依据形成新的分析身份。回写原样携带 `projectId/pageId/creationId/styleVersionId/inputDigest`。
- `preview`：返回 `{creationId,planDigest,snapshotDigest,layout:{width,height,layers},assets:[{versionId,png}]}`，可直接交给 `renderPagePreview`。`store-preview` 接收上述身份与 `png`；完整解码及尺寸核对后登记待确认参考。
- `confirm-visual`：`{creationId,previewSha256,actor:'user',contentMatches:true,styleMatches:true,contentEvidence,styleEvidence,evidence}`。`confirm-plan`：`{creationId,planDigest,actor:'user',evidence}`。独立保存视觉与权威清单确认，目标已编辑时旧规划不能采用。
- `create`：`{creationId,maxCalls:0}` 用于全复用；新增另带 `actor:'user',purpose:'production',route:'transparent-first-v3',stopCondition` 及明确正预算。重复采用已有批次及其原批准，不恢复或转移原额度。
- `assemble`：`{creationId}`。`review`：`{creationId,pageDigest,status:'pass'|'revise',...视觉确认字段}`。读取的 `creation.assembly` 显示当前真实装配与布局状态，旧确认不代替编辑后的审核。

分析结果保留五列 `rows`、`ordinaryTexts/artworkTexts/completions/ambiguities`，另带逐行 `mappings:[{componentId,usage:'reuse'|'new'|'unresolved',sourceComponentId?,versionId?,assessment}]`。`assessment` 必须为 **1至4000字的string文本**，使用七项带标签内容：“造型：…；功能：…；固定内容：…；颜色：…；材质：…；状态：…；适用依据：…”。不接受object或字段字典；每项须记录实际适用判断。布局为 `layout:{evidence,images:[{componentId,sourceBBox,placement,z,evidence}],texts:[{textIndex,placement,style,z,evidence}]}`；文字样式须明确 `fontFamily/fontSize/color/textAlign/fontWeight/lineHeight`。所有图片与普通文字须完整覆盖，源观察框和交付显示框分别填写；不能以模板补造缺项。

## 上传转换复用边界

`start` 的 `mode:'restyle',structureReferenceId` 可冻结实际上传结构原图并与正式风格角色区分。完整输入保存在 `creation.input`，供上传转换包装层记录需保留内容。确认、生产批准、批次成员、装配和完成统一调用可注入 `guardCreation(creation,{action,project})`；上传模式未接入内容对应门禁时拒绝这些操作。上传专属内容对应及入口由对应工作流提供。

前端 `initStylePages` 可选 `endpointPrefix / idPrefix / title / hideStart / creationMode / onCreation`，默认用于同风格新页；`open({creationId})` 继续原创建记录，`onCreation(creation)` 随当前任务切换更新专属审阅区。上传转换可以复用后续预览、确认、制作及装配控件，并使用独立路由与内容门禁。

## 验证边界

`test/editor/style-pages.test.js` 经公共服务、认证HTTP和实际编辑器模块验证完整全复用链路、普通文字、原图字节、独立新增预算、原组件门禁、部分成果续装配、错凭据、重启认证恢复、未知不重发、迟到编辑、内容与风格不符、关闭重开及原页面返回。浏览器栅格绘制、图片返回和原skill为明确受控边界；浏览器原绘制能力复用现有导出模块。实际画面、图片质量和统一4325生产样本由主代理另行核对，本票须保留该实际验收条件。
