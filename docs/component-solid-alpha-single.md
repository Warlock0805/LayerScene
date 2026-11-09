# 两次原制作后的独立单次透明续作

## 适用范围

同一透明PNG原制作以direct一次失败、solid一次内容合格用尽两次额度，尚缺合格透明成品时，可审阅独立新增一次alpha。服务只从原冻结账本定位唯一solid，核对原两次接收回执、完整工具返回、审核、PNG、源图、组件身份与清单；原请求必须failed、任务额度耗尽，图片级receipt须workflowEnded且owner released。未知、在途、暂停、保存待核对、未处理迟到返回、材料变化和已有合格补充均阻止新批准或新许可。

## 用户操作

在“组件制作与审核”的原solid结束记录点击“审阅单次透明续作”，查看原direct1、solid1、历史合计2/2、唯一solid的原attempt及PNG摘要、新增direct0/solid0/alpha1和谱系上限3。填写实际用户批准依据后，先“批准新增1次透明调用”，再明确“开始单次透明续作”。批准不会直接调用图片。面板显示排队、结果待核实、保存阻塞、质量失败及合格状态，始终可返回画布。

准备保存受阻时，在同一批准下继续保存原任务；登记或未知后核对原请求和同次原返回，不创建新请求。每次alpha使用全新无历史执行者，仅接收冻结唯一solid、完整通用提示词、原样参数及一次许可。原主体造型、连续不透明内面、边框与高光保持，仅使主体外背景透明。一次真实质量失败即结束；合格即停。

## 公开协议

基础路径`/api/projects/<projectId>/alpha-solid-single`沿正式编辑器认证。

| 操作 | 输入与结果 |
| --- | --- |
| GET基础路径 | 查看方案与批准，dispatchGranted:false。 |
| POST /proposal | `{predecessorTaskId}`，只读核验原两次历史并冻结完整材料快照。 |
| POST /approve | `{proposalId,digest,actor:"user",evidence}`，保存独立批准与唯一requestId。 |
| POST /start | `{approvalId}`，提交同一工程主聊天；并发和准备恢复仍使用同一请求。 |

新批准schema为`component-alpha-solid-single-approval-v1`，continuationKind为`alpha-solid-single`；方案与批准分别保存在`componentGeneration.solidSingleProposals`、`solidSingleApprovals`。本期maxCalls为1、phaseCallLimits为`{direct:0,solid:0,alpha:1}`、originalBudget为2/2、lineageCallLimit为3。历史预算保留一个原task的2/2，不构造其他执行期。同根缺件与既有全部续作类型互斥，同批准只消费一次。

新固定发布`black-white-pair-ui-assets-2026-11-09-solid-alpha-single`及其manifest保存全部冻结资源；intermediate_policy为`reviewed-solid-root-alpha-single-v1`。原任务继续按其原发布及契约只读核验。原账本总额度耗尽后仍可能显示next alpha/not_initialized，服务另行核对原失败请求及图级终结回执，保持原账本状态。

## 合格交付与停止保护

合格新PNG沿原字节保存为独立组件版本，经既有补缺关系关联原根成员；predecessor.rootTaskId与lineageTaskIds只引用实际原task。原失败任务、原请求与审核不改为成功。原根缺件及当前卡片可投影新合格版本，普通文字、明确放置、整屏布局审核保持独立。

暂停时同次合格版本入库并延后应用，合法恢复仅应用同一版本。根方向替换后，已发出alpha的迟到原返回仍保存独立版本，恢复和重开不自动装配旧方向。保存、正式导出与备份保留原PNG和历史材料；新许可仍须由原Python事务advance直接授予。

软件受控验证及真实宿主、浏览器、图片的证据分别记录在[任务01](../.scratch/reward-solid-alpha/issues/01-solid-alpha-continuation.md)。单件合格与奖励页面完整交付分别验收。

所属执行期正常结束后，合格具体版本按只读档案核验继续用于装配、导出和完整备份。它不依赖已释放的活动锁，也不授予新的调用许可。状态查询保留上次装配结果；新的明确装配操作重新核对原始PNG和合格依据，成功后更新当前装配结果，旧操作回放仍保留历史。

奖励确认弹窗的实际C01单次alpha已合格，原PNG完整入库，原两次制作、原失败任务及消耗保持；C02的原direct已合格，未创建其条件式追加批准。两件新图和三条独立文字已在固定页面装配，整屏布局审核通过、保存及产品进程重开一致。C01审核保留内面近255的轻微半透明提示；实际图片、原生执行关系及最终交付证据沿[奖励交付任务](../.scratch/workflow-reliability/issues/06-complete-interface-delivery.md)记录。
