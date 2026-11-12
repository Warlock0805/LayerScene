# 订阅分析规划与既有任务的范围映射

核对日期：2026-11-12。范围为主工作区 `.scratch/<feature>/issues/` 的 138 张正式任务，排除独立工作树和历史副本。逐票核对状态，并读取与本方案重叠的任务正文、9 张开放任务及最新交接。当前统计为 126 张 completed、3 张 wontfix、9 张开放，与最新交接一致。

本文件约束新规格与后续任务拆分，不改变旧票正文、状态、评论和验收证据。当前阶段为方案整理；旧请求、授权和余额保持原归属。

## 既有能力与本次增量

已完成票证明其既有适用范围；新通道及新入口仍需验证自身增量。仅有完成标签不能排除后续发现的具体缺陷。

| 能力 | 既有承接 | 本次必要增量 |
| --- | --- | --- |
| 本地工程、保存、备份与恢复 | [工程恢复](../layerscene/issues/22-portable-project-recovery.md)、[工程操作](../workspace-unification/issues/16-unified-project-operations-portability.md) | 将新增工程对话、分析任务和来源纳入既有保存及副本隔离；保留旧工程交接摘要。不另建备份系统。 |
| 图片分析、组件与文字清单编辑 | [组件分析修订](../workflow-alignment/issues/09-component-analysis-editing.md)、[统一分析入口](../workspace-unification/issues/03-unified-analysis-and-component-list.md) | 接入订阅执行与工程对话，复用清单、标注、修订和版本机制；核对实际图片输入与不确定项。 |
| 整套 UI 规划 | [整套组件规划](../layerscene/issues/16-ui-suite-component-plan.md) | 接入订阅与连续讨论，保持页面确认、组件版本及复用关系；只补新输入组织和结果关联。 |
| 参考资料、风格与组件复用 | [参考范围](../workflow-alignment/issues/05-scoped-reference-images.md)、[跨工程风格](../workflow-alignment/issues/08-cross-project-style-use.md)、[单实例修订](../usability-and-integration/issues/10-component-version-reuse.md) | 工程对话提交前可核对实际参考范围并排除；参考与修改目标分开。已有资源管理和同步能力沿用。 |
| 图片制作、真实审核及装配 | [组件制作](../unified-project-coordination/issues/03-image-coordination.md)、[装配](../unified-project-coordination/issues/04-workspaces-delivery.md)、[单界面交付](../usability-and-integration/issues/07-component-production-assembly.md) | 新对话交接到原通道，并回流原图、原审核和调用记录。制作执行与单件审核机制沿用。 |
| 批准、许可与预算账本 | [真实授权入口](../workflow-reliability/issues/01-trusted-host-return.md)、[批次持续执行](../workflow-reliability/issues/02-batch-authorization-execution.md) | 新入口保留真实用户要求来源，引用适用批准；订阅用量单独表达。平台许可仍需实际成立。 |
| 主聊天连接、续期与接续 | [连接 P06](../portable-codex-connection/issues/06-work-chat-availability-continuation.md)、[主聊天入口](../unified-project-coordination/issues/02-project-coordinator-routing.md) | 对真实旧工程活动挑战与身份证据不匹配安排窄范围兼容修复和验证；不重新开发整套绑定。新订阅身份另行建立。 |
| 调度、方向替换与原请求保护 | [多图调度](../unified-project-coordination/issues/08-multi-image-scheduling.md)、[方向替换](../unified-project-coordination/issues/09-direction-replacement.md) | 将订阅分析加入独立通道，补跨通道依赖、目标冲突及控制动作；复用原制作调度与图片账本。 |
| 离开继续、暂停停止与重开恢复 | [离开及恢复](../unified-project-coordination/issues/05-history-recovery.md)、[历史执行权保护](../unified-project-coordination/issues/10-historical-project-continuation.md)、[原任务恢复](../workflow-alignment/issues/16-task-recovery.md) | 明确页面、分析服务与桌面宿主各自的存活条件；新增分析流的未知、原返回保全及重开核对。原制作保护继续复用。 |
| 任务查看与恢复操作 | [统一任务中心](../workspace-unification/issues/14-unified-task-center-recovery.md)、[任务摘要](../workflow-reliability/issues/04-task-summary-recovery.md) | 工程对话展示并指向同一任务记录；对话中的暂停、停止、继续调用既有业务控制边界，避免独立的恢复表单、状态或第二套操作逻辑。 |

## 9 张开放任务的保留位置

以下继续由原票负责；本次只引用适用证据或未完成条件，不复制为新的实现票，也不自动启动原验收。

| 原票 | 实际剩余工作 | 与本次方案的关系 |
| --- | --- | --- |
| [P12：独立使用接续链](../portable-codex-connection/issues/12-independent-use-validation-docs.md) | 反向 Codex 项目更换后的真实文字回流、采用、保存及冷重开 | 保留原桌面接续验收。新订阅账号授权与工程对话迁移是不同增量，不重列整套安装、项目更换验收。 |
| [U05：截图换风格](../usability-and-integration/issues/05-canvas-natural-language-creation.md) | 原有路线的真实宿主、图片质量、采用及后续版本关联 | 沿用制作能力，截图路线原差项归原票；新对话交接仅验证新增入口与原路线衔接。 |
| [U06：代表界面扩展整批](../usability-and-integration/issues/06-representative-page-batch.md) | U05 整票完成后，验代表采用及剩余批次 | 保留原依赖，不把代表批量制作加入订阅规划的新增实现范围。 |
| [U09：多图调度与恢复](../usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 原生图片工具同时调用的真实证据 | 保留原生图片并发未验项。新分析与制作重叠是另一项观察，不能据此关闭 U09。 |
| [U13：综合创作交付](../usability-and-integration/issues/13-integrated-experience-acceptance.md) | 等待 U06/U09/U14/U15/U16，完成原综合链及体验比较 | 综合验收仍归原票。新规格只验证订阅对话加入后的衔接差项，不重跑或复制全部创作起点。 |
| [U14：布局调整](../usability-and-integration/issues/14-layout-adjustment.md) | 指定布局修改的真实产物、保留项、采用和保存 | 原实际图片修改归原票。新订阅布局建议只产生分析结果，两者分别验收。 |
| [U15：文字整体视觉稿](../usability-and-integration/issues/15-text-visual-creation.md) | 无参考图文字起点的真实出图、质量与采用 | 原出图验收归原票。订阅文字建议及交接按新范围验收，不替代实际出图质量。 |
| [U16：整图局部修改](../usability-and-integration/issues/16-full-image-detail-edit.md) | 局部修改的真实图片、范围外保护与采用 | 沿用既有修改路线，不新增另一套局部修图任务。 |
| [W07：插件同任务比较](../workflow-reliability/issues/07-plugin-entry-comparison.md) | 插件正式装配、审核、交付、恢复及操作收益比较 | 独立保留在原计划，排除出本次订阅对话实施前沿，也不设为新能力前置。 |

原 3 张 wontfix 为连接 P01/P03/P14，其默认手动连接、逐界面长期聊天及批量聊天准备流程已有替代。其历史事实保留，本次新任务不重新引入这些流程。

## 后续拆票仅承接的缺口

下列为增量范围分组；已确认并发布的 11 张端到端任务见[任务索引](ticket-proposal.md)，当前完成与执行状态见[统一总览](task-status.md)。

1. **用户订阅与首条分析闭环：** 本地个人授权、可用能力和错误提示、明确提交、返回保存、订阅用量边界；此前桌面连接票不覆盖 SIWC。
2. **连续工程对话与资料范围：** 多轮来源、可编辑结果、实际参考范围、排除与目标保护，复用现有工程及资源数据。
3. **四类分析接入：** 分别完成文字设计建议、图片清单、布局风格建议及整套 UI 规划的新通道链路；复用既有产物结构和编辑能力。
4. **旧持续身份的具体兼容缺陷：** 活动挑战与对应身份证据持久化、续期交错、原操作证据恢复及真实旧工程验证。新缺陷单与 P06 既有完成记录建立关联，不抹除历史结论。
5. **方案到制作及成果回对话：** 真实用户要求和批准来源、冻结输入、现有制作通道、原图与审核回流、适用采用；不重建图片执行器或账本。
6. **双通道调度与控制：** 新分析队列与既有制作队列协作，目标和依赖排序，统一暂停、停止、方向替换及状态反馈。
7. **分析中断与跨通道恢复：** 订阅流断开、同次原返回保存、实际服务中断后明确继续、迟到保护；原制作恢复逻辑沿用。
8. **对话迁移与账号隔离：** 新对话数据进入既有工程保存及分享机制，旧资料形成可检查摘要，换账号或独立副本时隔离调用权。

各新增切片自行包含入口、业务行为、持久化、失败反馈和相应验收。最终只补验新增能力之间的衔接；不单独新增“重做全部基础能力”“通用环境搭建”或“全量重复验收”任务。实际接入与视觉证据必须有有效授权；部分旧样本无适用证据时保留未验，不能以范围去重降低验收标准。

## 依赖与证据规则

- 已完成能力作为复用基线，不列成重新等待的任务。若新入口改变其行为，只验证受影响路径；发现具体回归时形成最小修复范围。
- 旧开放票只有在其完整结果确实阻塞某个新切片时才建立阻塞边；单纯共享模块、主题相似或共享一个历史样本不构成阻塞。
- 原生制作身份缺陷不阻止订阅分析独立开发和受控验证；涉及该旧工程的真实制作链必须先满足其身份条件。
- 真实外部验证的缺失与实现依赖分开记录。受控通过不代表真实宿主或图片质量通过；新任务正式完成仍需其全部适用验收。
- 旧票的完成、开放和被替代状态保持当前事实；删除历史票、合并旧预算、重发未知请求均不属于本次范围整理。

参考：[现行规格适用关系](../spec-ticket-applicability.md)、[逐票验收](../open-tasks-20261110/acceptance-status.md)、[最新交接](../open-tasks-20261110/handoff-20261112.md)、[正式规格](spec.md)。
