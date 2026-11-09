# 清单批次与界面装配

## 编辑器操作

“组件制作与审核”中的“生成可编辑界面”沿用当前页面已经批准的范围。每个成员显示批准时间、原总调用上限及已有结果，优先复用合格成员，尚未制作的成员可以分配原批准内的上限。点击“按批准范围连续制作”保存稳定批次并提交明确工作；排队、候选待审核与合格交付分别显示。

批次摘要分别显示合格数、缺件、普通文字关联、原分配上限和原账本领取调用数。排队不领取图片许可。原请求失败或未知且没有在途工具许可时，可以继续其他明确成员；原请求及候选保留。未知工具许可继续占用原任务，不重发。同系列实际派发、跨系列并发、alpha隔离、停止条件和熔断仍由原组件skill协调。

布局须先实际观察参考及交付图片，再通过绑定聊天或公共工程接口登记。面板的“查看布局来源、明确关联与显示框”用于审阅依据；“采用已记录布局”一次装配已明确成员，随后可返回画布选择、调整和保存。填写实际全屏对照记录后可以记录“布局合格”或“需要微调”。任意图层、文字、版本或层级改变后，原布局结论显示待审核。页面布局合格与正式风格定稿是不同操作。

## 稳定归属与预算

批次保存 `pageId`、页面清单摘要、源参考摘要和逐成员的 `approvalId/componentId/requestId/taskId`。单个批次可以关联多个适用批准；已有成功或失败任务都复用原请求；多个批次复用同一待提交成员，分配上限保持一致，不把未用分配借给其他成员。历史清单保留对应批准，不用最近批准覆盖全部成员，也不恢复已耗尽额度。

普通文字按清单摘要和原条目序号取得 `textRef`，例如 `<listDigest>:T001`。 同批不同 `textRef` 必须关联独立文字实例；登记和应用方案时合并检查已有归属，旧工程关联冲突显示为 `conflict`，对应布局审核待复核。明确重新关联独立实例后可继续装配。相同文案的不同条目是不同文字成员。人工文字由明确 `instanceId` 关联；缺少关联时显示待关联，不按文案或图层名称匹配。页面含未关联人工文字时，新增文字须显式声明 `createNew:true`，避免重复添加。

图片成员先沿原制作任务关联组件UUID，再绑定具体合格版本。原页面组件采用局部重生成版本后，布局旁表可明确记录该现有 `instanceId/versionId`；同组件的合格局部版本可继续使用，原清单摘要和局部修订摘要分别保留。

## 上期独立透明续作的补缺与历史结果

[合格中间图独立透明续作](component-alpha-intermediate.md)的合格PNG保存为独立版本，通过根direct任务、直接前驱和本次续作的三方关联补齐原C01。`componentGeneration.supplementations`分别保存`predecessorTaskId`（根任务）、`intermediateTaskId`（第一后继）及`successorTaskId`（本期），并绑定具体版本和摘要；原失败回执保持当时结果。

暂停和方向替换保护沿完整谱系追溯根任务的原装配批次，不能因新执行期未直接携带原批次而绕过。暂停时已发出的合格结果入库，`deferredApplication`与`deliveredVersionId`保留原版本，画布应用延后；合法恢复后只应用同一保存版本。普通文字、人工编辑、原PNG和整屏审核边界保持，保存、导出及重开核对三段预算及补缺谱系。本期真实alpha2/2均质量失败，谱系6/6耗尽，合格版本与补缺关联为空；该正向链保持未验，不能将失败终态保存或受控合格夹具视为真实合格补缺。

## 单次透明续作的完整谱系与当前装配

[已批准单次续作](component-alpha-intermediate.md)的谱系为原direct → solid后继 → 上期alpha-only → 本次single，四段实际预算1/1、3/3、2/2、1/1，累计7/7。本次同一2172×724原PNG已实际合格，版本`3b29625d-ff19-489e-aa08-e5656a7cab48`、根补缺`d3181224-ac26-4192-9948-633315b1ff1a`保存；旧2/2质量失败及三代原failed/released/ended不改。

本次task的`predecessor.taskId`指上期alpha-only，`rootTaskId`指原direct，`lineageTaskIds`保留三个历史task。补缺的`predecessorTaskId`指根C01，`intermediateTaskId`指直接前驱上期alpha-only，`successorTaskId`指本次single，另保存完整谱系、版本与PNG摘要。装配逐级核对同源/页面/界面版本/清单/组件、各代批准、请求、契约和图片级终态，再读取新版本自身的合格交付。原根任务不增加binding，历史requestStatus failed保持；当前成员、制作卡片及页级收尾经已核验补缺投影为qualified、error:null。

合格补缺先成为待明确装配成员；原批次登记具体新版本和现有实例后，才应用独立显示框及普通文字。应用重新核验原PNG和交付，沿完整谱系保护暂停与任意祖先方向替换。暂停时保存原版本并延后应用，合法恢复仅用同一版本；已替换方向的迟到原PNG与独立版本仍保存，恢复和冷重开不自动应用旧方向。软件与审查见[装配验证](../.scratch/unified-project-coordination/evidence/07-alpha-single-assembly-software.md)及[最终双轴](../.scratch/unified-project-coordination/evidence/review-alpha-single-assembly-final.md)，51与48两组适用测试有重叠，不相加。

[真实最终核对](../.scratch/unified-project-coordination/evidence/07-alpha-single-assembly-final-verification.json)确认根批次组件2/2、文字3/3，当前页2图片及3普通文字共5层；同一计划两次实际采用仅一个operation。原10对象、4旧版本元数据保持，显示框与原PNG像素分开。对照640×480原图与实际画布记录整屏revise，视觉定稿待确认；这与单件合格同时准确展示。

[导出](../.scratch/unified-project-coordination/evidence/07-alpha-single-export-verification.json)及[完整备份逐件验证](../.scratch/unified-project-coordination/evidence/07-alpha-single-backup-files-verification.json)核对6文件及manifest、549份备份文件、5版本/5合格档案。新原PNG摘要`f44d785bcce563f6be51b85be40fb6659fdd90d47696d2b8da5e21c63b2e694d`、完整谱系和四段预算保持。产品进程在相同4325重开后，全新Chrome恢复revision108及相同5层、2/2、3/3和revise，再保存且磁盘一致。完整入口、反馈、返回及证据边界见[真实收尾](../.scratch/unified-project-coordination/evidence/07-real-alpha-single-closeout.md)；旧历史失败不重判，本次产品进程/Chrome重开与原Codex宿主重开证据分别保留。

## 公共工程接口

以下接口使用编辑器已有本机来源、会话凭据与错误格式；写入需 `X-LayerScene-Token`。路径前缀均为 `/api/projects/:projectId/`。

| 方法与操作 | 输入及结果 |
| --- | --- |
| POST `assembly-batches` | `{operationId,pageId,listDigest,members:[{componentId,approvalId,maxCalls}]}`；返回批次和带稳定 `textRef` 的普通文字成员。创建本身不派发请求。 |
| POST `advance-assembly` | `{batchId,enabled:true/false}`；开启或暂停后续提交。沿用原请求；暂停不取消在途调用。返回批次投影。 |
| GET `assembly-state/:batchId` | 返回成员生产及装配状态、`qualified/total/missing`、普通文字、`pageDigest` 和布局审核。 |
| POST `assembly-plan` | 登记下面所述布局旁表，返回不可变 `digest`。不改变五列清单，也不调用生图。 |
| POST `apply-assembly` | `{batchId,planDigest,operationId}`；验证依赖、明确版本和目标快照，一次提交画布；返回 `{project,state}`。 |
| POST `review-assembly` | `{batchId,pageDigest,status:'pass'或'revise',reviewer,evidence}`；记录对当前画布的实际布局审核。缺件、文字待关联和待装配时不能标为合格。 |

`assembly-plan` 输入：

```json
{
  "batchId": "批次标识",
  "sourceReferenceId": "冻结参考标识",
  "sourceSha256": "冻结参考摘要",
  "evidence": "实际观察与布局来源",
  "images": [{
    "componentId": "C01",
    "instanceId": "明确的已有图片实例标识",
    "versionId": "明确的当前合格版本标识",
    "referenceBBox": [0, 0, 1000, 500],
    "placement": {"x": 0, "y": 0, "width": 500, "height": 250, "rotation": 0},
    "z": 0,
    "evidence": "已观察交付主体与参考的对应关系",
    "placeExisting": true
  }],
  "texts": [{
    "textRef": "清单摘要:T001",
    "instanceId": "明确的已有文字实例标识",
    "placement": {"x": 50, "y": 25, "width": 200, "height": 30, "rotation": 0},
    "style": {"fontFamily": "sans-serif", "fontSize": 24, "color": "#ffffff", "textAlign": "center", "fontWeight": 400, "lineHeight": 1.2},
    "z": 2,
    "evidence": "实际文字框与样式观察"
  }]
}
```

示例中的标识和尺寸用于说明字段，实施时必须使用公共接口返回的真实标识与实际观察值。`referenceBBox` 使用冻结原图左上原点、右下边界排除的原像素坐标；已有任务冻结identity时必须吻合。`placement` 为独立的页面显示变换，不能把裁参考框自动当成成品主体框。布局可保留透明留白、阴影或绳索，PNG原文件不裁切、不缩放、不重新编码。

图片尚未交付时可保留旁表草案；实际交付后，应用显示框前须登记当前实例的明确关联。已有图片默认只关联并保留其所有属性、位置、尺寸、旋转、显隐、锁定和分组；只有明确 `placeExisting:true` 才应用旁表显示框与层级，同时验证目标未改变且可编辑。已有普通文字只关联，保留当前人工内容及样式。新增对象按明确层级插入，其他对象相对次序保持。原合格实例已被用户撤销时，默认保持待装配；用户明确恢复时可记录 `restoreMissing:true` 并使用新装配操作标识。

新页中已经确认复用的具体合格版本，在原批准与装配记录明确为首次放置、且当前尚无对应实例时，同样须在该图片项显式填写 `restoreMissing:true`；缺少此字段会保留待装配，不自动创建实例。该许可仅沿原批次成员和具体版本首放，不增加制作范围或图片额度。已有人工撤销的实例继续保留撤销结果；只有另有明确恢复授权时才可填写该字段。无法核实首次放置或恢复授权时记录缺口，先核对原记录。已有实例仍须使用真实 `instanceId`，核对冻结 `targets` 的快照与目标版本；应用已有显示框使用 `placeExisting:true`，人工编辑与原归属保护保持。

## 原子性与状态

当前页连续制作可在原认证完成回写中登记 `assemblyObservation`，分别实际观察源框、交付 PNG 显示框及独立文字，再通过同一装配实现自动应用。初次图层绑定时保存目标快照与版本，后续成员完成不会重排已编辑成员。已有实际方案通过 `/assembly-plan` 的 `autoApply:true` 进入相同路径，已应用方案不反做后续编辑。协议与交互见[连续分层创作](continuous-creation.md)。

布局登记冻结关联对象快照及目标版本；手动修改后再撤销回同值，旧方案仍须重新登记。装配在文件读取后重新核对当前工程、页面和目标对象，页面已变时拒绝迟到装配，当前编辑保留。缺失或摘要错误的原素材定位到对应成员，其他明确文字仍可形成部分成果；无效成员归属、布局或样式在提交前拒绝；新对象的层级不能拆开已有图层组。

一次改变画布的装配对应一次编辑历史。重复收尾只核对关联、画布没有变化时，保留用户现有撤销和重做记录；生产账本、批准、批次、旁表与幂等操作记录仍保存。原操作网络重放只返回当前结果，不反做用户撤销，也不增加图层、历史或图片预算。新一轮明确装配使用新操作标识。保存并重开保留批次、关联、具体版本和审核证据，跨服务重启的消息凭据与精确执行恢复由任务11负责。

`partial` 表示尚有缺件、待关联文字或待装配成员；全部成员已装配而布局尚未审核时为 `awaiting_layout_review`。制作面板同时显示组件合格数量及整屏结论，已审核的 `revise` 明确显示“整屏需要调整”。只有当前画布摘要与对应方案审核相符且全部成员完整装配才为 `complete`；原素材失效后的历史通过记录保留，当前布局投影为待核对。单件合格不代表整页完成。

## 页级文字与装配收尾

原批次成员已结束或原请求明确失败、未知后，组件制作协调者沿同一职责桥承接 `kind:'page-closeout'` 请求。它接收全部原清单文字、合格素材的具体版本与原图位置、当前画布及目标快照。相同页面、界面版本与清单只有一个页级负责人；原文字的唯一明确关联在同页后续批次继续使用，不按相同文案猜测人工对象。

收尾只处理已有成果、独立文字、布局及整屏审核，不授予图片调用。图片、文字与布局继续以原批次记录为准。`assembly-state` 的 `closeout` 提供负责人、原请求、状态、逐条缺口与下一动作；聊天结束不改变布局合格结论。重复继续、冷重开和未知结果沿原请求核对，原请求失败时保留结果与错误。原范围内需要调整时，从装配工作区继续本页文字与装配。

协调者通过原认证回写 `result.pageCloseout`：

```js
{
  observationMethod: 'actual-image-review',
  sourceReferenceId, sourceSha256, pageDigest,
  evidence: '冻结原图、合格素材及当前整屏的实际观察',
  plan: { images, texts }
}
```

`plan` 使用原装配旁表的图片、文字、明确关联和实际显示框。服务验证冻结原图、原页摘要、目标快照及目标版本，再由同一装配实现保存。装配之后，协调者接到当前画布的新收尾请求，实际对照整屏后使用 `review:{status:'pass'或'revise',reviewer}` 替代 `plan` 回写；一次回写不能同时应用新布局并审核该新画布。没有可执行方案时，用 `gaps` 字符串数组记录真实缺口。无变化的缺口不会自动反复投递；未通过的整屏保持需要调整。

同页文字关联、具体图片版本、人工名称、内容、位置及层级受原装配保护。迟到观察与当前画布或目标版本不符时拒绝应用；暂停的批次保留在途成果，暂停期间不应用页级收尾。

## 验证边界

`test/editor/scene-assembly.test.js` 经公共工程服务、HTTP与真实编辑器模块验证稳定文字归属、同文案独立成员、明确几何、原PNG字节、人工对象保护、局部合格版本关联、部分交付、缺失素材、原子拒绝、布局审核失效、幂等、撤销恢复和保存重开。聊天与图片交付采用确定性外部替身。

已有正式 PNG 的隔离副本已在统一产品地址完成实际查看、独立文字与图片实例调整、重复收尾、撤销重做、导出和保存重开，原 PNG 字节保持；两件合格与整屏需要调整同时显示。证据与适用版本见[专项验收矩阵 A07](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)。当前样本为局部重建，不能据此声明整屏定稿或本轮真实生图通过。真实生产批准、已耗尽预算及在途请求以主代理保存的原记录为准。

2026-10-31，集成基线 `15cf195` 上的任务10实现通过全仓 `node --test` 105项（0失败），其中11项为装配增量测试；完整编辑器与消息桥相关回归同时通过。

正常结束并释放owner的合格版本仍可按原PNG、契约及审核档案只读核验，供新的明确装配操作使用。状态查询和旧操作回放保留当时结果，新的明确操作重新核验来源并更新当前结果；新图片调用仍须原执行边界许可。

奖励确认弹窗另有独立真实样本：C01原制作两次后，经另批准的单次alpha得到合格原PNG；C02首次direct合格。固定七层、三条独立文字、精确主体框和整屏布局已通过，revision105正式导出在弹窗区域外RGBA差异0。保存、产品进程重开和正式备份恢复副本均保留原图；副本数值改为+200、原工程仍为+100。该样本预算及证据沿[奖励交付任务](../.scratch/workflow-reliability/issues/06-complete-interface-delivery.md)独立记录，与原专项的历史结论分别保留。
