# LayerScene 唯一入口与统一界面规格及任务

Status: ready-for-agent

[唯一功能入口与统一操作界面规格](spec.md)记录六个功能入口、统一操作规则、64 条用户故事及 16 组验收场景。实施状态为验收完成，集成分支为 `codex/workspace-unification`。

验收采用已确认的真实界面模块与工程服务联合边界，外部 Codex／生图返回受控替代，固定 4325 地址补充真实布局与导航验证。新增外部调用须另行确定范围与预算。

[产品基线](../layerscene/spec.md)与[工作流及组件自动化](../workflow-alignment/spec.md)继续提供既有能力约束；入口组织、界面一致性与自动衔接以本目录规格为准。既有完成记录和证据保留其原适用范围。

## 任务索引

01–21 已完成，完成依据以各任务的 Resolution 和验收证据为准；标签用于分诊，不代表完成状态。[最终双轴代码审查](evidence/final-code-review.md)的1项修正已复核闭合。当前工程界面的批量组件范围见[任务18验证](evidence/18-current-page-scope.md)，快速范围选择见[任务19验证](evidence/19-quick-page-selection.md)，导入图片编辑见[任务20验证](evidence/20-imported-source-layer.md)，提交前项目提示见[任务21验证](evidence/21-project-required.md)。

| 任务 | 前置任务 | 用户故事 | 验收场景 |
| --- | --- | --- | --- |
| [01 统一导航与上下文承接](issues/01-workspace-navigation-context.md) | 无 | 1、2、3、4、5、6、7、8、57、62、63、64 | U01、U02、U03、U04、U06、U14、U15 |
| [02 文字与截图创作统一](issues/02-unified-text-screenshot-creation.md) | 01 | 3、9、10、11、15、16、20、57、61、64 | U03、U04、U05、U06、U14、U15 |
| [03 组件分析与清单编辑统一](issues/03-unified-analysis-and-component-list.md) | 01 | 2、3、21、22、23、24、25、26、27、57、64 | U02、U03、U04、U06、U07、U14 |
| [04 素材与参考图管理统一](issues/04-unified-assets-and-references.md) | 01 | 42、43、44、60 | U03、U04、U14、U16 |
| [05 风格保存与正式定稿统一](issues/05-unified-style-management.md) | 01 | 38、39、40、41 | U02、U03、U10、U14、U16 |
| [06 清单组件制作、复用与装配统一](issues/06-unified-component-production-assembly.md) | 03 | 27、29、30、31、35、36、60、61、64 | U03、U06、U09、U14、U16 |
| [07 组件局部修订与候选版本管理统一](issues/07-unified-component-revision-candidates.md) | 06 | 16、30、32、33、57、60、61 | U02、U03、U06、U09、U14 |
| [08 指定范围同步组件版本](issues/08-scoped-component-version-sync.md) | 07 | 34、60、61 | U03、U09、U14 |
| [09 制作经验管理归入组件制作](issues/09-production-experience-management.md) | 06 | 36、37 | U03、U14、U16 |
| [10 重新设计与整体外观修改统一](issues/10-unified-redesign-scene-appearance.md) | 02、07 | 12、13、15、16、33、58、60、61 | U03、U05、U06、U09、U14 |
| [11 风格复用创建与上传换风格统一](issues/11-unified-style-reuse-restyling.md) | 02、05、06 | 14、15、25、31、35、39、40、41 | U03、U05、U09、U10、U16 |
| [12 批量导入与界面创作统一](issues/12-unified-batch-import-creation.md) | 02 | 17、18、19、20、44、45、46、49、56、57、61 | U03、U04、U06、U08、U14、U16 |
| [13 批量组件分析与制作统一](issues/13-unified-batch-analysis-production.md) | 03、06 | 17、18、19、25、27、28、29、31、35、46、56、57、61 | U03、U06、U07、U08、U09、U14 |
| [14 任务中心与原任务恢复统一](issues/14-unified-task-center-recovery.md) | 01 | 52、53、54、55、56、57、58、59、61、64 | U02、U03、U06、U13、U14 |
| [15 单项与批量删除恢复统一](issues/15-unified-deletion-restoration.md) | 04 | 47、48、49、50、51、60、61 | U03、U08、U11、U12、U14 |
| [16 工程操作与完整备份恢复统一](issues/16-unified-project-operations-portability.md) | 01 | 8、57、58、59、60 | U01、U03、U14、U16 |
| [17 完整工作流与旧入口收口验收](issues/17-workflow-integration-entry-closeout.md) | 02、03、04、05、06、07、08、09、10、11、12、13、14、15、16 | 1–64 | U01–U16 |
| [18 按当前界面选择组件处理范围](issues/18-current-page-component-scope.md) | 13 | 单张与批量规则、页面管理及排序 | U03、U06、U07、U08、U09、U14 |
| [19 批量组件处理快速选择界面](issues/19-quick-page-selection.md) | 18 | 快速选择与范围恢复 | U03、U06、U08、U14 |
| [20 导入界面图片选择](issues/20-imported-image-selection.md) | 12 | 原图及图层选择与编辑 | U04、U06、U14、U16 |
| [21 提交前选择Codex项目提示](issues/21-codex-project-required.md) | 14、16 | 项目选择、原请求与输入保持 | U03、U06、U13、U14 |

## 实施顺序与完成规则

- 01–17 已完成，完整路径、唯一入口和跨功能一致性按[最终验收矩阵](evidence/17-final-validation-matrix.md)核对。
- 03 可直接分析已有原图，13 可直接批量分析已有图片，不以先生成界面为前提。
- 每项任务交付一条可操作且可独立验证的用户路径，所需上下文整理包含在相应交付内。保留既有能力的可达入口，再逐项统一内部操作；17 负责完整路径和入口清单的最终验收。
- 完成任务时，在对应文件中记录实际验证结果和证据，再更新状态。外部请求的排队、未知、暂停及部分成功分别记录，不能据此标记全部完成。
- 01–16 分别承担 64 条用户故事与 U01–U16 的实施覆盖；17 进行跨功能整体验收。

## 验证边界

- 以真实编辑器界面模块、HTTP 工程服务、工程文件与可见结果组成完整验证链路，仅在外部 Codex／生图边界使用受控返回。
- 自动化使用独立临时工程；需要服务时使用临时端口，不打开产品浏览器。删除与永久删除验证仅使用测试数据。
- 产品界面在 http://127.0.0.1:4325/ 检查布局、导航、焦点与键盘操作，由主代理统一维护该服务。
- 覆盖明确提交、单张与批量一致性、成功与失败提示、返回原界面、保存重开及旧任务恢复。保留原图、版本、批准、预算、原请求身份及已有聊天绑定。
- 受控返回的业务验证与真实浏览器观察分别记录证据。本规格不追加真实生图或聊天额度，也不启动独立 Codex 环境。
