# LayerScene 实施任务

[产品规格](spec.md)是本组任务的需求依据。每张任务票独立记录交付行为、前置任务和验收条件。

待实施的[用户连接与独立使用规格](../portable-codex-connection/spec.md)定义面向新用户的 Codex 连接、项目与聊天恢复、运行环境及数据目录行为，12 项任务及依赖见[独立任务索引](../portable-codex-connection/README.md)。客户端直连接入受真实只读可行性门槛约束。

待实施的[唯一入口与统一界面规格](../workspace-unification/spec.md)统一六个功能入口、单张／批量交互与明确提交规则。该增量独立于下列既有任务完成记录。

## 当前结果

01–40已按各票验收条件关闭。聊天分工增量在 `integration/chat-routing` 集成：固定4325完成同项目下两工程5个真实聊天、界面版本复用、规划往返、认证候选采用恢复及保存重开，图片调用0；故障、改名兼容和接续采用确定性覆盖，边界见[聊天归属验收矩阵](evidence/33-chat-routing-product-validation.md)及[审查修复](evidence/chat-routing-review-fixes.md)。规则见[聊天归属决策](../../docs/adr/0003-project-and-interface-conversations.md)。当前实际奖励工程7页、5个素材版本；重新设计页的0调用复用、六层编辑、采用恢复和导出已验证。完整证据与验证边界见[实施状态](implementation.md)、[重新设计验收](evidence/20-redesign-product-validation.md)及[双轴审查](evidence/final-code-review.md)。

面板间距与按功能记忆宽度的增量验收见[任务26](issues/26-workflow-panel-preferences.md)及[实际记录](evidence/26-panel-preferences-validation.md)。

## 执行规则

- 从前置任务均已完成的任务开始；初始可执行任务为 01。
- `ready-for-agent` 表示任务具备可供实施的规格，实际开工仍受 `Blocked by` 约束。
- 完成以本票验收证据为准；实现状态、技术阻塞和未验证部分分别记录。
- 01 是消息接入的首个实施门槛；通过后 02 与 03 可分别推进，后续遵循依赖关系。
- 实际生图前确认对应样本、范围、路线和预算，复用仍适用的证据。
- 当前实施顺序：画布与对象修改（23 → 12），创建到分层（09及10 → 11 → 24），风格与多页面扩展（13–22）。23可直接从已完成05/06开始；12复用已合入09服务，不等待09真实图片验收关闭。10须具备09真实闭环及23、12能力。24仅贯通当前页，不依赖13的新页管理。
- 01–08保留原完成证据；新界面验收归23/24和相应未完成任务，历史完成不等于改版完成。实际对照见 `docs/canvas-workbench-design.md`。
- 15负责可核验、可选择并持久保存的正式风格基准；16–18分别负责从该基准进入整套规划、新页及上传转换的实际接线与全链验收。后续入口实施前明确显示待实现，不作为15的现有可用流程。

- 聊天分工按30 → 31 → 32 → 33推进，保留当前五类桥接、旧请求认证与原skill账本。开发实现和真实宿主验收分别记录，不将规则确认写成产品已具备能力。

## 任务目录

新增整理能力见[任务34：工程与上传参考图的可恢复删除](issues/34-delete-projects-and-uploaded-references.md)，对应用户故事75–76。

| 编号 | 任务 | 前置任务 | 规格用户故事 |
| --- | --- | --- | --- |
| 01 | [网页提交到 Codex 并显示真实响应](issues/01-codex-message-roundtrip.md) | 无 | 1、29、31、32 |
| 02 | [请求状态与重复提交保护](issues/02-request-state-and-deduplication.md) | 01 | 31、32、33、59 |
| 03 | [创建、编辑和重开本地界面工程](issues/03-local-scene-project.md) | 01 | 2、8、25、26、38 |
| 04 | [独立文字层编辑](issues/04-editable-text-layers.md) | 03 | 18、19、20、57 |
| 05 | [图层组织与撤销恢复](issues/05-layers-and-undo.md) | 04 | 25、27、36 |
| 06 | [通过 Codex 修改选中对象](issues/06-codex-object-editing.md) | 02、04 | 28、29、30、37 |
| 07 | [上传参考图并确认组件清单](issues/07-reference-and-component-plan.md) | 06 | 5、6、7、10、11、12、18、19、21、22 |
| 08 | [文字描述生成整体视觉稿](issues/08-text-to-visual-draft.md) | 07 | 4、9、12 |
| 09 | [单个组件真实生成、审核与入库](issues/09-component-generation-and-review.md) | 07 | 12、13、14、15、16、17、23、54、59 |
| 10 | [按清单生成并装配完整界面](issues/10-scene-generation-and-assembly.md) | 09、23、12 | 5、13、14、15、18、22、23、39、60 |
| 11 | [生成任务中断后续作](issues/11-generation-resume.md) | 10 | 32、33、58、59、60 |
| 12 | [局部重生成与素材版本恢复](issues/12-instance-regeneration-history.md) | 23 | 28–30、34、36、37、53、63、64、66 |
| 13 | [多页面与共用组件复用](issues/13-pages-and-component-reuse.md) | 09、24 | 24、25、43、53、64、65、66 |
| 14 | [指定范围同步组件版本](issues/14-scoped-version-sync.md) | 12、13 | 35、36、53 |
| 15 | [界面定稿并建立正式风格版本](issues/15-finalize-style-version.md) | 05、10 | 40、41、53 |
| 16 | [按正式风格规划整套 UI 组件清单](issues/16-ui-suite-component-plan.md) | 13、15 | 45、46、47、48、49 |
| 17 | [沿用正式风格生成新界面](issues/17-new-scene-from-style.md) | 08、13、15 | 4、9、14、39、42、43 |
| 18 | [上传界面转换为正式风格](issues/18-restyle-uploaded-scene.md) | 13、15 | 5、6、7、14、39、44 |
| 19 | [保持布局的整体视觉重生成](issues/19-regenerate-scene-visuals.md) | 10、12 | 50、53、60 |
| 20 | [保留内容的界面重新设计](issues/20-redesign-scene.md) | 08、10、12 | 51、52、53 |
| 21 | [导出原始组件、整屏预览与布局数据](issues/21-assets-preview-layout-export.md) | 05、10 | 54、55、56、57、60 |
| 22 | [工程备份、迁移与完整恢复](issues/22-portable-project-recovery.md) | 11、12、13、15 | 3、38、53、55、56、57、58 |
| 23 | [常驻画布工作台与直接编辑](issues/23-canvas-workbench.md) | 05、06 | 25–30、36–38、61、66 |
| 24 | [从创作输入到可编辑图层的连续流程](issues/24-continuous-layered-creation.md) | 08、10、11、23 | 4–23、31–33、38–39、58–62、66 |
| 25 | [可编辑文字效果与预览一致性](issues/25-editable-text-effects.md) | 04、12、21 | 18–20、56–57 |
| 26 | [创作面板间距与视图偏好](issues/26-workflow-panel-preferences.md) | 23 | 常驻工作台的面板外观与显示偏好 |
| 27 | [Windows批处理启动与服务选择](issues/27-windows-service-launcher.md) | 03 | 本机服务启动与既有服务选择 |
| 28 | [图层删除与组件库可恢复删除](issues/28-delete-layers-library.md) | 05、13 | 当前页删除与素材库恢复 |
| 29 | [页面删除与恢复](issues/29-delete-pages.md) | 05、13、28 | 页面确认删除、撤销、恢复与任务保护 |
| 30 | [工程项目绑定与持续界面身份](issues/30-project-interface-chat-identity.md) | 13、20、22、29 | 67、69、70、73 |
| 31 | [同项目聊天创建、关联与请求路由](issues/31-project-chat-routing-adapter.md) | 01、02、30 | 67–69、72、74 |
| 32 | [阶段交接、聊天接续与工作台入口](issues/32-chat-handoff-lifecycle-workbench.md) | 12、24、30、31 | 68–74 |
| 33 | [同项目多聊天真实链路验收](issues/33-chat-routing-product-validation.md) | 30、31、32 | 67–74 |

| 34 | [工程与上传参考图的可恢复删除](issues/34-delete-projects-and-uploaded-references.md) | 28、29、33 | 75–76 |

| 35 | [工程列表按钮与文件夹入口](issues/35-project-list-folder-actions.md) | 22、34 | 77 |

| 36 | [工程删除弹窗、永久删除与可见文件夹](issues/36-project-deletion-dialogs-and-visible-folders.md) | 34、35 | 78 |

| 37 | [工程文件对应展示与关联备份清理](issues/37-project-files-and-owned-backup-deletion.md) | 35、36 | 79 |

| 38 | [参考图可恢复移除与历史任务保全](issues/38-reference-removal-with-pending-analysis.md) | 34 | 80 |

| 39 | [已删除资源的统一永久删除](issues/39-resource-trash-permanent-deletion.md) | 28、29、37、38 | 81 |

| 40 | [自动刷新保留详情展开状态](issues/40-disclosure-state-during-refresh.md) | 23、24、26 | 82 |

| 41 | [分析请求反馈与结束等待](issues/41-analysis-request-closeout.md) | 24、31、34、38 | 83 |

| 42 | [工程内页面与组件批量删除](issues/42-batch-resource-deletion.md) | 28、39 | 84 |

| 43 | [页面列表排序选择](issues/43-page-list-sorting.md) | 28、42 | 85 |

| 44 | [批量删除排序选择](issues/44-batch-deletion-sorting.md) | 42、43 | 86 |

86条用户故事映射到上述任务；61–66补充画布工作台、连续创建、候选采用及风格扩展；67–74补充工程/界面聊天归属、阶段交接与生命周期；75–76补充工程与上传参考图删除恢复；77补充工程列表与本机目录入口；78补充工程删除弹窗、永久清除及实际目录可见性；79补充实际工程文件对应显示与可选关联备份清理；80补充参考图选择列表整理与历史任务独立保全；81补充全部回收区的永久清理及具体引用保护；82补充刷新后的展开、收起与阅读位置保持；83补充分析反馈、超时核对与明确结束等待；84补充工程内页面与具体组件版本的批量删除和永久删除；85补充页面列表的创建时间与名称排序选择；86补充批量删除弹窗的排序与勾选范围保持。跨任务流程以各票交付及最终用户行为共同验收。
