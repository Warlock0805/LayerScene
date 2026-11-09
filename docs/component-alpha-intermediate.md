# 合格中间图的独立透明续作

## 已批准单次透明续作的完整交付

专项teal/C01本次唯一alpha实际1/1、合格1/1，历史6加本次1为谱系7/7，unknown0、owner released。独立版本`3b29625d-ff19-489e-aa08-e5656a7cab48`经完整三代前驱补齐根C01，原PNG2172×724、SHA-256 `f44d785bcce563f6be51b85be40fb6659fdd90d47696d2b8da5e21c63b2e694d`在工具原图、原返回、候选、版本、导出与备份中一致。原根批次现组件2/2、独立文字3/3，当前C01卡片qualified、error:null；根请求历史failed与原任务无binding保持。证据见[真实收尾](../.scratch/unified-project-coordination/evidence/07-real-alpha-single-closeout.md)。

本次已完成真实入口、单件审核、根补缺、明确装配、整屏审核、幂等、导出和产品进程冷重开。现产品代码`1ff51266`、PID52896、地址`http://127.0.0.1:4325/`，专项revision108与磁盘一致、editorDirty=false；2图片和3普通文字共5层。整屏审核为revise，视觉定稿仍待确认；素材合格与整屏待调整分别展示。原10项专项任务全部completed，旧13/16、6/8及旧图片失败是已结束执行期的历史结果，当前相同交付义务由本次合法版本的完整链满足。

### 单次范围、接口与预算

[冻结提案v1](../.scratch/unified-project-coordination/samples/alpha-interior-preservation/proposal.md)及[原生批准](../.scratch/unified-project-coordination/samples/alpha-interior-preservation/approval.json)绑定新增最多1次alpha，提案SHA-256为`67ba9e2c4983b3a162a7f300a72103fffaef97c415ec0bcfdc65c20ba1e46372`。唯一输入为原已审solid，attempt `3c5e4b3161f8422a9e7420d77f52db28`、PNG SHA-256 `5291973960f52cbef41b7e4f19ebdb925f0a345cb1c53fd042c3ac86585a15f7`。本次没有重做direct或solid，实际调用一次且无重试；原其他样本与奖励额度独立。

固定版本为`black-white-pair-ui-assets-2026-11-09-alpha-single`，指纹`e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f`，`continuationKind:"alpha-single"`、`intermediate_policy:"reviewed-solid-alpha-single-v1"`、批准schema `component-alpha-single-approval-v1`。公开基础路径`/api/projects/<projectId>/alpha-single`沿本机编辑器认证：GET仅查看，POST `/proposal`审阅三代历史、`/approve`保存实际用户批准、`/start`单独提交工程主聊天请求。实际浏览器验证批准后task0、单独开始后唯一task1；批准、开始及执行权均不代替原advance图片唯一许可，见[真实入口核对](../.scratch/unified-project-coordination/evidence/07-alpha-single-browser-preflight-verification.json)。

新批准、request/task、contract、制作执行期及owner/run独立。`historicalBudgets`分别保留原direct1/1、solid后继3/3、上期alpha-only2/2，`originalBudget`为6/6；本次`maxCalls:1`、阶段上限`{direct:0,solid:0,alpha:1}`、`lineageCallLimit:7`。服务只读核验权威solid、完整原返回/审核/源图/清单/身份和三代终态、owner释放、实际消耗及停止条件，保持跨kind唯一活跃、同批准一次消费、准备并发与冷恢复同身份。旧ledger actual_calls:null不反填，四段预算分别追溯。

### 冻结提示词与隔离

新版本`ALPHA_SINGLE_PROMPT`的完整文本为：

> 将参考图中的完整青绿色按钮作为一整块前景保留：浅青色圆角外缘、青绿色内面和上缘水平高光均属于主体。按钮内面是连续、不透明的实心区域。将按钮圆角外轮廓之外的黑色画布转换为真实透明，只在圆角外边缘保留原有抗锯齿过渡。保持参考图的主体轮廓、横纵比例、颜色和高光位置。输出一张完整按钮组件PNG。

工具参数仅含该prompt、实际冻结的唯一solid `referenced_image_paths`和`transparent_background:true`，不追加源页文字排除或遮挡补全段落，不传`num_last_images_to_include`。实际执行者fresh `fork_turns="none"`，只接收最小完整冻结包和一次许可，观察唯一solid并保存/展示同次完整原对象与原PNG，图级owner单独审核与写账本。[原生图片核验](../.scratch/unified-project-coordination/evidence/07-alpha-single-native-image-verification.json)与[运行独立核对](../.scratch/unified-project-coordination/evidence/07-alpha-single-runtime-verification.json)证明唯一调用、同exec展示及原hint文件字节一致；[原尺寸边缘复核](../.scratch/unified-project-coordination/evidence/07-alpha-single-edge-verification.json)和四个1:1深浅底检查片支持实心内面、边框及高光保持。本次样本合格不表示其他组件必然合格。

一次真实质量失败即结束；未知、保存失败、归属不明、材料变化、暂停、替换、熔断或耗尽均停止新增调用并核对同次原返回。新执行期不改写旧失败、不换工具或算法修补原PNG，也不从其他批准取得额度。

### 完整谱系、装配与持久化

本次`predecessor.taskId`指上期alpha-only，`rootTaskId`指原direct；`lineageTaskIds`完整保留原direct、solid后继、上期alpha-only。补缺的`predecessorTaskId`指根C01，`intermediateTaskId`指直接前驱，`successorTaskId`指本次single，完整谱系与具体版本、PNG摘要共同保存。根成员经核验补缺读取当前合格版本；当前qualified与原requestStatus failed分别保留，历史任务不增加binding。

暂停沿完整谱系追溯根装配批次；暂停时合格原版本保存并延后应用，合法恢复仅应用同一版本。当前或任意祖先方向替换时，同次原PNG与独立版本保存，恢复及冷重开不自动装配旧方向。原根批次漏读补缺已修复，51项软件结果、48项修复复验按各自范围使用且不相加；[全新双轴复核](../.scratch/unified-project-coordination/evidence/review-alpha-single-assembly-final.md)均0。

[最终装配核对](../.scratch/unified-project-coordination/evidence/07-alpha-single-assembly-final-verification.json)证明同一计划实际采用两次只保存一个operation，2图片和3普通文字共5层；原10对象及4旧版本元数据保持。实际整屏审核revise后，[导出](../.scratch/unified-project-coordination/evidence/07-alpha-single-export-verification.json)保留6文件及manifest，完整备份549文件、5版本/5合格档案经[逐件核对](../.scratch/unified-project-coordination/evidence/07-alpha-single-backup-files-verification.json)与原源一致。[真实产品进程冷重开与全新Chrome](../.scratch/unified-project-coordination/evidence/07-alpha-single-browser-final-verification.json)恢复revision108及相同版本、文字、谱系与revise；本次不是新的Codex宿主重开证明，原宿主证据沿[专项矩阵](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)复用。新旧材料、奖励和两处已有修改由[最终保护](../.scratch/unified-project-coordination/evidence/07-alpha-single-final-preservation.json)核对。

## 上期2次透明续作的冻结协议与历史结果

下文描述上期独立批准最多2次、累计6的执行期。其实际2/2、质量失败和原缺件结论保持；本次合法single完成同根交付，不重判上期图片。

独立透明续作将已真实审核合格的solid原PNG继续制作成透明组件。它使用独立批准、请求、契约、制作执行期和图片级owner/run，只包含alpha；原direct及第一后继的材料、失败结论、预算和回执保留。适用范围与验收见[正式规格](../.scratch/unified-project-coordination/spec.md#已审合格solid的独立透明续作)和[专项矩阵](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)。

## 入口与批准

在“组件制作与审核”查看已结束的第一后继记录，点击“审阅独立透明续作”。面板显示合格中间图来源、历史direct已用1/1、第一后继已用3/3、历史合计4/4、本次新增最多2次alpha及谱系总上限6。核对停止条件和实际用户批准依据后，点击“批准新增2次并开始透明续作”，任务提交同一工程主聊天。准备保存受阻时，“继续已批准的独立透明”沿同一批准和请求核对补存。

本轮批准固定为专项工程teal/C01；唯一输入是第一后继已审合格solid，原attempt `3c5e4b3161f8422a9e7420d77f52db28`，原PNG SHA-256 `5291973960f52cbef41b7e4f19ebdb925f0a345cb1c53fd042c3ac86585a15f7`。[真实批准](../.scratch/unified-project-coordination/samples/alpha-intermediate/approval.json)绑定[冻结提案v1](../.scratch/unified-project-coordination/samples/alpha-intermediate/proposal.md)，新增上限2、累计上限6。历史批准继续保持原用途，原7次样本、violet、第一后继旧3次与奖励额度各自保留。

合格即停，首次真实内容质量失败才可进行第二次alpha。未知、保存失败、归属不明、材料漂移、暂停、方向替换、熔断和额度耗尽均停止新调用；先核对原attempt和同次返回，不能重新生成代替保存。按钮实心内面、边框和高光沿原单件质量标准审核。

## 权威材料与独立身份

服务端从原任务记录定位输入，不接受客户端提交任意PNG。审阅、批准及新调用前核对以下材料：

- 两代原task、批准、冻结工作流与指纹、contract、原源图/权威清单及组件identity，确保同页、同界面版本、同根组件和单件规格一致。
- 已审核solid的attempt、原接收记录、完整工具返回、原PNG和实际质量结论；同时核对原direct与两次失败alpha的完整返回、审核及摘要。失败alpha不进入新执行者输入。
- 两代原请求、图片级成员、owner/run、锁、失败终态及缺件；图级工作流已结束且owner释放。未知、在途、未保存返回、待核对操作或已有合格补缺均阻止新许可。

原祖先均只读。新批准schema为`component-alpha-intermediate-approval-v1`，任务和批准均保存`continuationKind:"alpha-intermediate"`。新task的`predecessor.taskId`引用第一后继，`predecessor.rootTaskId`引用最初direct任务；`historicalBudgets`分别保留1/1和3/3，`originalBudget`表达历史合计4/4，`lineageCallLimit`为6。旧ledger的`actual_calls:null`保持，实际历史消耗由逐次许可、原返回和审核核对。

同一根缺件的独立solid后继与alpha续作共用唯一活跃保护。历史终态与累计消耗核验后，本次新批准只消费一次；重复点击、并发和冷重开不能创建另一份调用权。当前批准只覆盖历史4加本次最多2，不自动形成后续新增额度。

## 公开接口与执行

接口沿用本机编辑器认证，基础路径为`/api/projects/<projectId>/alpha-intermediate`。

| 操作 | 请求 | 结果 |
| --- | --- | --- |
| 查看 | `GET`基础路径 | 返回方案和批准索引，`dispatchGranted:false`。 |
| 审阅 | `POST /proposal`，`{predecessorTaskId}` | 参数指向已结束的第一后继task；返回`id`、`digest`、冻结快照、历史预算、新阶段上限和谱系上限。 |
| 批准 | `POST /approve`，`{proposalId,digest,actor:"user",evidence}` | 绑定实际用户的新范围及2次额度，保存独立批准与固定`requestId`；同一依据幂等。 |
| 开始 | `POST /start`，`{approvalId}` | 提交工程主聊天原请求，返回请求及工程；本接口不授予图片许可。 |

工程保留`componentGeneration.intermediateProposals`和`intermediateApprovals`。请求上下文带`predecessorTaskId`、`continuationKind`、`approvalId`、`pageId`、`componentId`和`maxCalls:2`，冻结成员阶段上限为`{direct:0,solid:0,alpha:2}`。

图片级协调者沿原`/api/component-codex`认证回写完成执行领取、reference与`initialize`。应用将本期初始化映射为`initialize-alpha-intermediate`，权威历史快照以`intermediate`传入新的固定版本`black-white-pair-ui-assets-2026-11-08-alpha-intermediate`。旧任务继续使用各自冻结版本。

新契约的`intermediate_policy`为`reviewed-solid-alpha-intermediate-v1`，`intermediate_authority`保存权威历史引用；已审solid按原字节复制到新执行目录的`references/C01-solid.png`，由`intermediate_reference_path`绑定。新执行期只建立alpha阶段，不伪造solid成功或重做direct/solid；首次预留前本期`reserved_calls`为0。

首轮和每次合法重试都须先创建全新`fork_turns="none"`执行者。完整新批准由图片级协调者核验，专用执行者仅接收唯一合格solid及摘要、完整冻结提示词和工具参数、attempt、一次许可、独立保存路径及必要治理信息。只有本次`advance`直接返回`application.dispatchGranted:true`及`work`才授予一次调用，专用执行者按[alpha隔离协议](component-alpha-isolation.md)保存同次完整原对象及原PNG。图级账本仍由原owner单独写入和实际审核。

新执行目录沿现有`generation/<taskId>/`组织，原对象保存到`returns/<attempt>.json`，隔离PNG及短回执保存到`alpha/<attempt>/`。权威核验写入独立`generation/intermediate-checks/`，不改两代旧目录。准备中断仅在未登记执行的原准备窗口内接续同一批准、requestId和冻结输入；登记、派发或未知后核对原请求与原attempt。纯终态收尾不申请fresh执行者或新许可。

## 补缺、暂停与保存

真实合格的新PNG才保存为独立组件版本。`componentGeneration.supplementations`中的`predecessorTaskId`关联根direct任务，`intermediateTaskId`关联第一后继，`successorTaskId`关联本次透明续作；`versionId`、`sourceComponentId`和`sha256`明确补缺版本，版本来源中的`generation.predecessor`保留两代追溯。原失败回执仍表达原缺件。

服务沿完整`predecessor`链追溯根任务的原装配批次，核对暂停、授权与当前界面归属。暂停或替换后，已发出的返回按原版本保存；合格版本可入库并记录`deferredApplication`、`deliveredVersionId`，自动画布应用延后。用户合法恢复原批次后，仅应用同一已保存版本；重复完成及重开不重复创建版本、图层或调用。

普通文字、显示框、布局和整屏审核沿[界面装配](scene-assembly.md)保持独立。保存、导出与重开须核对原PNG、独立版本、两代补缺关系和三段预算，当前人工编辑与撤销结果继续保护。素材合格和局部补缺不等于整屏定稿。

## 验收边界

新增软件须完成受控验证、两轴审查修复复核及零图片公开流程，再执行批准范围内真实样本。真实调用、全新执行者、参数、原返回、单件审核及合格补缺/保存导出重开分别取证。新软件及零图片验证已通过，核心与入口追加修复的全新双轴最终均0/0。本期实际alpha2/2、累计谱系6/6，两张均中央实心内面透底孔洞失败；透明合格0、独立版本和补缺关联为空，原请求failed、owner released、workflowEnded=true、unknown0。首轮与重试的全新隔离、完整原返回及失败审核已有真实证据；合格补缺、装配与保存导出重开仍未验。见[本期最终回执](../.scratch/unified-project-coordination/evidence/intermediate-runtime/teal-dd1f00e7/runtime-final-receipt.json)及[运行审计](../.scratch/unified-project-coordination/evidence/intermediate-runtime/teal-dd1f00e7/runtime-audit-receipt.json)。本期真实Chrome失败终态查看、返回画布保存及原成果保全已通过，见[权威收尾报告](../.scratch/unified-project-coordination/evidence/07-real-intermediate-closeout.md)。最终专项revision98与磁盘一致；17份历史材料、4旧PNG及版本元数据、10旧画布对象和原奖励保持。原三图4/7、violet1/4、首后继3/3、本期2/2合计实际10次，各批准余量独立，当前画布保存不替代真实合格补缺链。当前部署及07/06未完成条件以[专项矩阵](../.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)为准。
