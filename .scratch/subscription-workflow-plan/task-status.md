# 新旧任务状态总览

核对日期：2026-11-18。统计以主工作区 `.scratch/<feature>/issues/` 为准。旧现场状态沿用最近保存的证据；本次验收进度记录于各新票。后续入口、工具偏好及自主验收授权见 [开发接续](continuation.md)。

## 总体状态

| 范围 | 总数 | 已完成 | 被替代 | 开放 |
| --- | ---: | ---: | ---: | ---: |
| 原任务 | 138 | 126 | 3 | 9 |
| 本次新任务 | 11 | 11 | 0 | 0 |
| 合计 | 149 | 137 | 3 | 9 |

- `Status: ready-for-agent` 表示范围足够明确。是否完成由 `Resolution: completed` 和适用验收证据判断。9 张开放票均为原任务。
- 11 项本地实现已合入 `codex/subscription-workflow-integration-20261112`，文档基线为 `75af3385`。真实接入及调用按各自验证单授权和留证。
- 原 9 票保持开放，旧持续目标保持暂停；其历史批准、原请求及剩余额度不因本次确认自动接续。依赖已满足也不等于获得新的执行授权。
- 126 张完成票保留其原适用范围及证据。本次只核对记录，不宣称重新验证全部旧功能；新增回归或兼容问题单独追踪。
- 3 张 `wontfix` 为已被替代的连接流程，保留原历史及未勾条件，不作为待开发事项，也不计为完成。

## 新任务实施与验收

前缀 S 表示本次订阅协作任务，各票均为 `ready-for-agent`。

| 编号与任务 | 完成状态 | 任务依赖 | 当前执行状态 |
| --- | --- | --- | --- |
| [S01：个人订阅接入与用量边界](issues/01-subscription-authorization.md) | 完成 | 无 | 真实授权与模型目录通过。`28aee68d` 扩充平台限流保护和授权回执诊断，旧请求未派发 |
| [S02：工程内首条文字分析闭环](issues/02-first-text-analysis.md) | 完成 | S01 | `9d366807` 的缺头兼容路径已通过一次真实纯文字分析。任务 `494dea72-2166-4aa9-8ab3-e0a2343630cc` 的三条建议和四条待澄清项保存重开一致 |
| [S03：连续对话、资料范围与方案修订](issues/03-continuous-project-dialogue.md) | 完成 | S02 | `0b086d86` 已集成，资料范围、修订及保存重开验收通过 |
| [S04：订阅看图与组件清单修订](issues/04-image-component-analysis.md) | 完成 | S03 | 固定编辑器 `6c22d7b3` 通过真实原图分析、质量核对、仅修订 C04 与保存重开，任务 `619a98bc-540b-4981-8b80-1a33e6f2bfac` |
| [S05：布局与风格建议进入工程方案](issues/05-layout-style-planning.md) | 完成 | S03 | `49785b3f` 通过真实布局请求。方案 `f8dcb3e0-08b6-41d4-a39d-3854a5849ffa` 的布局、视觉规范和制作要求保存重开一致 |
| [S06：订阅整套 UI 规划闭环](issues/06-ui-suite-planning.md) | 完成 | S03 | 真实确认两页并取得逐页清单，共用原背景、图标依赖及待确认项可查；修订后 rev146 保存重开，三个独立导出与返回画布通过，图片调用 0 |
| [S07：旧工程持续身份兼容修复](issues/07-historical-identity-continuity.md) | 完成 | 无 | `6a1b8efb` 已集成，真实旧工程原活动证据、双职责到期维护和保存冷重开均通过 |
| [S08：工程方案交接制作并回流成果](issues/08-production-handoff-return.md) | 完成 | S03 | C04 原请求 `a2d8b040` 满足两段等待；原批准、主聊天、原图、实际单件审核和账本已核对。独立质量、原底板和可编辑文字采用、修订 110 保存重开通过 |
| [S09：双通道排队与执行控制](issues/09-dual-channel-controls.md) | 完成 | S08 | 两条真实任务重叠 38.692 秒，分别保存并重开。固定编辑器 `ec632ae5` 的工程对话与任务中心均显示同一原制作的实际起止时间 |
| [S10：服务中断后的原任务恢复](issues/10-interruption-recovery.md) | 完成 | S09 | 真实在途切页、分析服务中断及制作宿主退出分别取证；原分析跨宿主退出继续并保存重开至 rev149，制作职责恢复，候选、批准及原历史保持 |
| [S11：旧工程对话交接与本地分享隔离](issues/11-dialogue-migration-sharing.md) | 完成 | S03 | 原 QA 交接入口操作 `3a191e50` 使当前 Codex 桌面实际切换到原主聊天 `01a1c4c5`；修订 176 及工程摘要不变 |

各票按自身适用证据关闭。S08 的实际制作采用已核验的专用主聊天；S07 使用独立真实旧工程核对历史身份兼容。

集成基线 `75af3385` 上，`node --test --test-concurrency=2 test/editor/two-workspaces-browser.test.js test/editor/suite-plan.test.js` 通过 13 项，涵盖既有规划、范围冻结、修订、保存重开和画布返回。测试使用临时回环服务及受控外部响应。

集成提交 `201619d0` 的 23 个相关测试文件通过 383 项，失败、取消和跳过均为 0。运行前后提交及测试相关源码一致。复验范围包括订阅、工程对话、规划、原制作、保存补存、宿主适配和工程备份。详见本机[文件清单](../worktrees/subscription-regression-201619d0-1ddd7395e02e4acbb57903f42a88b280/start.json)和[测试日志](../worktrees/subscription-regression-201619d0-1ddd7395e02e4acbb57903f42a88b280/results.tap)，日志 SHA-256 为 `A8C0C778012050D6BBA7972FA4744A70236FB8F9085916D458F22FAC3CFBC144`。

11 项本地实现合入的审查版本为 `aad5285c`。六个关联测试文件通过 61 项，失败、取消和跳过均为 0，运行前后提交一致。详见本机[恢复回归日志](../worktrees/subscription-recovery-regression-aad5285c-7eca3fa7fddc4278aa7523ac47ba1234/results.tap)，SHA-256 为 `1956A9E1BE7D50A3E2308EF8D8ED4883A51DFAAE35A3F67D6CB8354190BC868E`。独立[双轴审查](review.md)的规范问题 4 项和规格问题 5 项已修复并复验。

运行源码 `0fffaeeb` 的六个制作、调度与恢复文件通过 115 项，失败、取消及跳过为 0。四类分析反馈在 `9d5e845d` 通过 24 项。最终 S10、S06 隔离集成复验分别通过 47 项、72 项；详见[双轴审查与集成验证](review.md#最终修复复审与集成验证)。11 张新票全部按各票适用范围取得验收证据。

真实验证范围及证据见[真实验收验证单](live-verification.md)，后续自主执行按[接续授权](continuation.md#自主实施和验收授权)。

### 固定编辑器验收

- 固定地址 `http://127.0.0.1:4325/` 曾因旧进程与新页面版本不一致而无法加载新增脚本。升级前核对 12 个工程的持久修订，沿正常保存入口保存原 QA 工程，修订 174、文件 SHA-256 保持 `E1C0D6542BE126157734313A0AA43FECE5A58119A9D1BE864E1E95EDDECD9B51`。随后以 `683062b0` 的独立运行副本在同址启动，PID 38448，工程目录为 `E:\LayerScene\.runtime\editor-projects`，三个应用脚本均返回 200。真实浏览器门禁与保存重开证据见 [S02](issues/02-first-text-analysis.md#comments)。
- 验收版本 `2f3473d0` 以 PID 36928 在同址启动。重启前核对 13 个工程持久修订，仅经正常入口保存两个已知验收工程。重启前后两者摘要一致。真实浏览器验证组件分析入口、同工程页面选入及排除、实际 PNG 原图与来源版本、缺少风格依据的反馈、整套规划的正式风格要求、旧工程交接与补充历史保存重开。独立验收工程修订 8，原 QA 工程仍为修订 174 与上述摘要。独立工程仍仅有 S02 的一条 `not-dispatched` 分析任务。
- 最终运行版本 `0fffaeeb`，PID 34956。启动前只读核对 13 个工程，通过正常保存入口保存已打开的独立验收工程修订 8。原 QA 工程修订 174。重启前后两份文件摘要一致。浏览器重开后，任务中心显示当前页订阅分析 1 项、同一原请求及等待订阅条件，可返回画布。固定地址与工程目录见上。
- 2026-11-16 16:32（北京时间）固定地址启用 `23704519`，PID 12960。更新前保存，后续重开核对同一工程、页面和绑定。16 个工程、两张原图、原制作请求及其交付记录的摘要一致。经授权结束旧 S08 安排后，原请求保持 `unknown`，没有执行名额领取、实际开始或图片领取。[联合复验记录](live-verification.md#修复后的联合样本准备)
- 2026-11-16 17:06:58（北京时间）固定地址启用 `6c22d7b3`，PID 32008。更新前后核对同一 16 个存档、两张原图和原未知请求，摘要一致。该版本已完成 S04 真实看图及修订重开，S08 直接交接另见[现场记录](live-verification.md#新独立整体稿的真实提交)。
- 2026-11-16 17:34:38（北京时间）固定地址启用 `ec115a67`，PID 45388。更新前后核对 16 个存档、两张原图及旧请求的摘要一致。该版本通过原主聊天的实际领取和委派，图片执行及补签分析未开始。[真实时限复验](live-verification.md#明确交接分工后的真实时限复验)
- 2026-11-16 18:27:20（北京时间）固定地址启用 `a39e62db`，PID 15056。更新前后 16 个工程和原始参考摘要一致。该版本完成了两段等待、原 PNG 回流及真实双通道运行，已保存的原结果重开可查。[真实验收](live-verification.md#两段等待的受控验证与真实复验范围)
- 2026-11-16 18:52:03（北京时间）固定地址启用 `ec632ae5`，PID 13576。保存重开后 16 个工程、原参考和新候选原图摘要一致。两处公开入口均核对到同一原制作实际执行区间。此次仅查看原记录。[S09 真实验收](live-verification.md#s09-真实分析与制作重叠)
- 2026-11-18（北京时间）固定服务 `a74ff7ca`（PID `21032`）完成 S06 和 S10 真实验证。15:44 在同址以运行代码等价的 `1c9b0dfa`（PID `29092`）接回原制作职责，16 个存档及用量账本字节一致。原分析、原候选及已保存套系规划维持各自状态。[恢复证据](live-verification.md#制作宿主退出与同次分析恢复)
- 已合入且无本地文件的闲置工作树按批移除。各任务分支、历史备份、验证日志、运行副本及其他上下文工作树保留。

## 旧开放任务：9 张均保留原暂停边界

以下均为 `ready-for-agent`、未填写完成 Resolution。实施与验收进度按最近保存记录说明，不把缺少真实证据等同于功能从未开发。

| 原票 | 依赖状态 | 已有进度与原请求状态 | 剩余条件 |
| --- | --- | --- | --- |
| [P12：独立使用的一条完整接续链](../portable-codex-connection/issues/12-independent-use-validation-docs.md) | 七项前置已完成 | 清洁配置、项目更换、续期及诊断已有证据；旧请求 unknown，反向草稿 waiting，连接单已到期 | 反向更换后的真实文字回流、采用、保存及冷重开 |
| [U05：截图换风格与保留项](../usability-and-integration/issues/05-canvas-natural-language-creation.md) | 无未完成任务前置 | 入口和输入保护已验；原请求 unknown，独立页已准备 | 主聊天直接确认、有效身份、真实图片质量及采用 |
| [U06：代表界面采用后扩展整批](../usability-and-integration/issues/06-representative-page-batch.md) | 等待 U05 整票完成 | 代表界面扩展整批尚未通过验收 | 前置完成及适用批次授权后，验代表采用与剩余成员 |
| [U09：多图调度与局部中断恢复](../usability-and-integration/issues/09-multi-page-scheduling-recovery.md) | 无未完成任务前置 | 调度、局部恢复及工作流区间重叠已有证据 | 原生图片工具同时调用证据 |
| [U13：核心创作与交付的综合体验](../usability-and-integration/issues/13-integrated-experience-acceptance.md) | 等待 U06/U09/U14/U15/U16；U07/U10 已完成 | 核心综合体验未完成 | 各前置整票通过后，验原综合链衔接及操作收益 |
| [U14：保留内容的布局调整](../usability-and-integration/issues/14-layout-adjustment.md) | 无未完成任务前置 | 本地布局入口及独立输入已准备；原请求 unknown | 有效制作条件、实际布局修改、保留项、采用及重开 |
| [U15：文字创作整体视觉稿](../usability-and-integration/issues/15-text-visual-creation.md) | 无未完成任务前置 | 无参考图文字页已准备；原请求 unknown | 有效制作条件、真实新稿、质量、采用及重开 |
| [U16：整图局部细节修改](../usability-and-integration/issues/16-full-image-detail-edit.md) | 无未完成任务前置 | 局部入口已合入且本地已验；原桥曾 404，原请求和意图保留 | 有效制作条件、真实局部候选、质量、采用及结果重开 |
| [W07：插件完整同任务比较与采用结论](../workflow-reliability/issues/07-plugin-entry-comparison.md) | U02 已完成；独立保留 | 插件能力已整合；原等待 closed，续期挑战到期，后继分析未开始 | 同任务正式装配、审核、交付、恢复及收益比较 |

原请求的详细标识、独立验收范围和额度归属沿[最新交接](../open-tasks-20261110/handoff-20261112.md)及[原 20 票验收表](../open-tasks-20261110/acceptance-status.md)核对。未知请求只沿原标识核对合法返回；本次状态整理不重发、不续期、不挪用余额。

## 旧完成票与新增兼容缺口

P06 原失效接续及当时真实续期验收已完成；随后真实旧工程仍出现持续核验失败。两者适用时间、记录与样本条件不同。S07 承接活动挑战与身份证据兼容缺口，不能用 P06 完成或历史 229 项测试通过证明该缺口已修复。

U09 的原生图片工具同时调用仍未验；S09 的分析与制作双通道重叠不替代它。P12 的原项目更换链、U05/U14/U15/U16 的实际图片路线、U06/U13 的原批次及综合验收继续归旧票。W07 保持独立插件比较范围。

## 已被替代：3 张

| 编号与任务 | 状态 | 当前承接 |
| --- | --- | --- |
| [P01：项目与规划聊天手动绑定闭环](../portable-codex-connection/issues/01-client-interface-feasibility.md) | wontfix，保留历史 | 工程主聊天 C01/C02 |
| [P03：界面聊天按需绑定与统一业务路由](../portable-codex-connection/issues/03-submission-preflight-routing.md) | wontfix，保留历史 | 工程主聊天 C01/C02/C04 |
| [P14：批量聊天准备与就绪范围确认](../portable-codex-connection/issues/14-batch-chat-readiness.md) | wontfix，保留历史 | 多图业务批次 C08 |

## 已完成：126 张

以下逐票保留 `Resolution: completed`；标题链接指向各自完整验收及评论。前缀仅用于本总览识别：L 为基础能力，P 为连接，U 为使用与集成，A 为工作流对齐，C 为工程协调，W 为可靠性，X 为工作区统一，R 为奖励透明续作。

| 编号与任务 | 分诊标签 | 完成状态 |
| --- | --- | --- |
| [L01：网页提交到 Codex 并显示真实响应](../layerscene/issues/01-codex-message-roundtrip.md) | ready-for-agent | completed |
| [L02：请求状态与重复提交保护](../layerscene/issues/02-request-state-and-deduplication.md) | ready-for-agent | completed |
| [L03：创建、编辑和重开本地界面工程](../layerscene/issues/03-local-scene-project.md) | ready-for-agent | completed |
| [L04：独立文字层编辑](../layerscene/issues/04-editable-text-layers.md) | ready-for-agent | completed |
| [L05：图层组织与撤销恢复](../layerscene/issues/05-layers-and-undo.md) | ready-for-agent | completed |
| [L06：通过 Codex 修改选中对象](../layerscene/issues/06-codex-object-editing.md) | ready-for-agent | completed |
| [L07：上传参考图并确认组件清单](../layerscene/issues/07-reference-and-component-plan.md) | ready-for-agent | completed |
| [L08：文字描述生成整体视觉稿](../layerscene/issues/08-text-to-visual-draft.md) | ready-for-agent | completed |
| [L09：单个组件真实生成、审核与入库](../layerscene/issues/09-component-generation-and-review.md) | ready-for-agent | completed |
| [L10：按清单生成并装配完整界面](../layerscene/issues/10-scene-generation-and-assembly.md) | ready-for-agent | completed |
| [L11：生成任务中断后续作](../layerscene/issues/11-generation-resume.md) | ready-for-agent | completed |
| [L12：局部重生成与素材版本恢复](../layerscene/issues/12-instance-regeneration-history.md) | ready-for-agent | completed |
| [L13：多页面与共用组件复用](../layerscene/issues/13-pages-and-component-reuse.md) | ready-for-agent | completed |
| [L14：指定范围同步组件版本](../layerscene/issues/14-scoped-version-sync.md) | ready-for-agent | completed |
| [L15：界面定稿并建立正式风格版本](../layerscene/issues/15-finalize-style-version.md) | ready-for-agent | completed |
| [L16：按正式风格规划整套 UI 组件清单](../layerscene/issues/16-ui-suite-component-plan.md) | ready-for-agent | completed |
| [L17：沿用正式风格生成新界面](../layerscene/issues/17-new-scene-from-style.md) | ready-for-agent | completed |
| [L18：上传界面转换为正式风格](../layerscene/issues/18-restyle-uploaded-scene.md) | ready-for-agent | completed |
| [L19：保持布局的整体视觉重生成](../layerscene/issues/19-regenerate-scene-visuals.md) | ready-for-agent | completed |
| [L20：保留内容的界面重新设计](../layerscene/issues/20-redesign-scene.md) | ready-for-agent | completed |
| [L21：导出原始组件、整屏预览与布局数据](../layerscene/issues/21-assets-preview-layout-export.md) | ready-for-agent | completed |
| [L22：工程备份、迁移与完整恢复](../layerscene/issues/22-portable-project-recovery.md) | ready-for-agent | completed |
| [L23：常驻画布工作台与直接编辑](../layerscene/issues/23-canvas-workbench.md) | ready-for-agent | completed |
| [L24：从创作输入到可编辑图层的连续流程](../layerscene/issues/24-continuous-layered-creation.md) | ready-for-agent | completed |
| [L25：可编辑文字效果与预览一致性](../layerscene/issues/25-editable-text-effects.md) | ready-for-agent | completed |
| [L26：创作面板间距与视图偏好](../layerscene/issues/26-workflow-panel-preferences.md) | ready-for-agent | completed |
| [L27：Windows批处理启动与服务选择](../layerscene/issues/27-windows-service-launcher.md) | ready-for-agent | completed |
| [L28：图层删除与组件库可恢复删除](../layerscene/issues/28-delete-layers-library.md) | ready-for-agent | completed |
| [L29：页面删除与恢复](../layerscene/issues/29-delete-pages.md) | ready-for-agent | completed |
| [L30：工程项目绑定与持续界面身份](../layerscene/issues/30-project-interface-chat-identity.md) | ready-for-agent | completed |
| [L31：同项目聊天创建、关联与请求路由](../layerscene/issues/31-project-chat-routing-adapter.md) | ready-for-agent | completed |
| [L32：阶段交接、聊天接续与工作台入口](../layerscene/issues/32-chat-handoff-lifecycle-workbench.md) | ready-for-agent | completed |
| [L33：同项目多聊天真实链路验收](../layerscene/issues/33-chat-routing-product-validation.md) | ready-for-agent | completed |
| [L34：工程与上传参考图的可恢复删除](../layerscene/issues/34-delete-projects-and-uploaded-references.md) | ready-for-agent | completed |
| [L35：工程列表按钮与文件夹入口](../layerscene/issues/35-project-list-folder-actions.md) | ready-for-agent | completed |
| [L36：工程删除弹窗、永久删除与可见文件夹](../layerscene/issues/36-project-deletion-dialogs-and-visible-folders.md) | ready-for-agent | completed |
| [L37：工程文件对应展示与关联备份清理](../layerscene/issues/37-project-files-and-owned-backup-deletion.md) | ready-for-agent | completed |
| [L38：参考图可恢复移除与历史任务保全](../layerscene/issues/38-reference-removal-with-pending-analysis.md) | ready-for-agent | completed |
| [L39：已删除资源的统一永久删除](../layerscene/issues/39-resource-trash-permanent-deletion.md) | ready-for-agent | completed |
| [L40：自动刷新保留详情展开状态](../layerscene/issues/40-disclosure-state-during-refresh.md) | ready-for-agent | completed |
| [L41：分析请求反馈与结束等待](../layerscene/issues/41-analysis-request-closeout.md) | ready-for-agent | completed |
| [L42：工程内页面与组件批量删除](../layerscene/issues/42-batch-resource-deletion.md) | ready-for-agent | completed |
| [L43：页面列表排序选择](../layerscene/issues/43-page-list-sorting.md) | ready-for-agent | completed |
| [L44：批量删除排序选择](../layerscene/issues/44-batch-deletion-sorting.md) | ready-for-agent | completed |
| [P02：客户端设置与实际可用反馈](../portable-codex-connection/issues/02-local-client-connection-projects.md) | ready-for-agent | completed |
| [P04：有限等待与同一原操作恢复](../portable-codex-connection/issues/04-management-timeout-reconciliation.md) | ready-for-agent | completed |
| [P05：更换工程Codex项目](../portable-codex-connection/issues/05-change-engine-codex-project.md) | ready-for-agent | completed |
| [P06：主聊天失效检查与明确接续](../portable-codex-connection/issues/06-work-chat-availability-continuation.md) | ready-for-agent | completed |
| [P07：草稿保存与唯一提交](../portable-codex-connection/issues/07-persistent-pending-drafts.md) | ready-for-agent | completed |
| [P08：图片与组件运行环境准备](../portable-codex-connection/issues/08-image-component-runtime-setup.md) | ready-for-agent | completed |
| [P09：跨项目资料访问核验](../portable-codex-connection/issues/09-scoped-artifacts-access.md) | ready-for-agent | completed |
| [P10：稳定的数据位置与既有目录接入](../portable-codex-connection/issues/10-stable-local-data-location.md) | ready-for-agent | completed |
| [P11：数据目录迁移与失败恢复](../portable-codex-connection/issues/11-data-location-migration-recovery.md) | ready-for-agent | completed |
| [P13：工程引导与稍后本地编辑](../portable-codex-connection/issues/13-project-binding-onboarding.md) | ready-for-agent | completed |
| [R01：01 两次原制作后的独立透明续作](../reward-solid-alpha/issues/01-solid-alpha-continuation.md) | ready-for-agent | completed |
| [R02：02 核对原PNG主体显示框](../reward-solid-alpha/issues/02-visible-image-geometry-check.md) | ready-for-agent | completed |
| [C01：当前聊天接入与双工作区零图片闭环](../unified-project-coordination/issues/01-handoff-host-baseline.md) | ready-for-agent | completed |
| [C02：编辑器首次准备与主聊天自动唤起](../unified-project-coordination/issues/02-project-coordinator-routing.md) | ready-for-agent | completed |
| [C03：单图组件制作与合格素材回流](../unified-project-coordination/issues/03-image-coordination.md) | ready-for-agent | completed |
| [C04：合格组件与文字的界面装配](../unified-project-coordination/issues/04-workspaces-delivery.md) | ready-for-agent | completed |
| [C05：离开视图继续与中断后恢复](../unified-project-coordination/issues/05-history-recovery.md) | ready-for-agent | completed |
| [C06：专项完整流程验收与使用文档](../unified-project-coordination/issues/06-acceptance-docs.md) | ready-for-agent | completed |
| [C07：质量失败后的隔离透明回退](../unified-project-coordination/issues/07-isolated-alpha-fallback.md) | ready-for-agent | completed |
| [C08：多图批次确认与系列调度](../unified-project-coordination/issues/08-multi-image-scheduling.md) | ready-for-agent | completed |
| [C09：方向替换与旧版本在途结果保全](../unified-project-coordination/issues/09-direction-replacement.md) | ready-for-agent | completed |
| [C10：历史工程接续与执行权保护](../unified-project-coordination/issues/10-historical-project-continuation.md) | ready-for-agent | completed |
| [U01：建立新工程运行基线](../usability-and-integration/issues/01-fresh-project-baseline.md) | ready-for-agent | completed |
| [U02：插件最小零图片回流](../usability-and-integration/issues/02-codex-entry-probe.md) | ready-for-agent | completed |
| [U03：首次准备界面设计聊天并开始任务](../usability-and-integration/issues/03-design-conversation-start.md) | ready-for-agent | completed |
| [U04：组件聊天接收图片并形成可修订清单](../usability-and-integration/issues/04-component-analysis-workflow.md) | ready-for-agent | completed |
| [U07：单界面制作与可编辑装配](../usability-and-integration/issues/07-component-production-assembly.md) | ready-for-agent | completed |
| [U08：用整批总额预分配并执行组件制作](../usability-and-integration/issues/08-batch-budget-allocation.md) | ready-for-agent | completed |
| [U10：单实例修订与明确同步](../usability-and-integration/issues/10-component-version-reuse.md) | ready-for-agent | completed |
| [U11：在工作区保存风格并使用素材与经验](../usability-and-integration/issues/11-contextual-style-assets.md) | ready-for-agent | completed |
| [U12：保存、恢复并交付可编辑工程](../usability-and-integration/issues/12-editable-project-delivery.md) | ready-for-agent | completed |
| [A01：工作区与三个创作起点](../workflow-alignment/issues/01-workflow-workspace.md) | ready-for-agent | completed |
| [A02：版本比较与任务归属保护](../workflow-alignment/issues/02-interface-version-ownership.md) | ready-for-agent | completed |
| [A03：随工具提供组件工作流](../workflow-alignment/issues/03-bundled-component-workflow.md) | ready-for-agent | completed |
| [A04：截图与文字创作的风格、布局控制](../workflow-alignment/issues/04-style-layout-creation.md) | ready-for-agent | completed |
| [A05：多张参考图与局部参考范围](../workflow-alignment/issues/05-scoped-reference-images.md) | ready-for-agent | completed |
| [A06：文字、圈选与图层细节修改](../workflow-alignment/issues/06-targeted-detail-editing.md) | ready-for-agent | completed |
| [A07：提前保存风格并用于其他界面](../workflow-alignment/issues/07-save-and-reuse-style.md) | ready-for-agent | completed |
| [A08：跨工程选用风格](../workflow-alignment/issues/08-cross-project-style-use.md) | ready-for-agent | completed |
| [A09：直接分析图片与修订组件清单](../workflow-alignment/issues/09-component-analysis-editing.md) | ready-for-agent | completed |
| [A10：组件复用与一次制作确认](../workflow-alignment/issues/10-component-reuse-approval.md) | ready-for-agent | completed |
| [A11：单件自动制作与真实审核](../workflow-alignment/issues/11-automatic-component-production.md) | ready-for-agent | completed |
| [A12：依据审核自动修正与停止](../workflow-alignment/issues/12-review-driven-repair.md) | ready-for-agent | completed |
| [A13：自动装配与独立素材交付](../workflow-alignment/issues/13-component-assembly-delivery.md) | ready-for-agent | completed |
| [A14：多界面生成与分析调度](../workflow-alignment/issues/14-visual-analysis-scheduling.md) | ready-for-agent | completed |
| [A15：多界面组件制作调度](../workflow-alignment/issues/15-component-scheduling.md) | ready-for-agent | completed |
| [A16：中断恢复与未知结果处理](../workflow-alignment/issues/16-task-recovery.md) | ready-for-agent | completed |
| [A17：工作流升级后的旧任务兼容](../workflow-alignment/issues/17-workflow-upgrade-compatibility.md) | ready-for-agent | completed |
| [A18：制作经验记录与验证](../workflow-alignment/issues/18-production-experience-evidence.md) | ready-for-agent | completed |
| [A19：经验自动应用、禁用与回退](../workflow-alignment/issues/19-experience-application-controls.md) | ready-for-agent | completed |
| [A20：工程备份迁移与完整流程验收](../workflow-alignment/issues/20-portable-project-workflow-validation.md) | ready-for-agent | completed |
| [A21：批量导入图片与独立界面](../workflow-alignment/issues/21-batch-image-import.md) | ready-for-agent | completed |
| [A22：批量风格与布局创作及结果选用](../workflow-alignment/issues/22-batch-visual-creation.md) | ready-for-agent | completed |
| [A23：批量组件分析、确认制作与交付](../workflow-alignment/issues/23-batch-component-production.md) | ready-for-agent | completed |
| [W01：用已有 PNG 验证真实授权与回写入口](../workflow-reliability/issues/01-trusted-host-return.md) | ready-for-agent | completed |
| [W02：一次批次确认持续执行到成果提交](../workflow-reliability/issues/02-batch-authorization-execution.md) | ready-for-agent | completed |
| [W03：组件完成后持续补齐普通文字与界面装配](../workflow-reliability/issues/03-page-text-assembly-closeout.md) | ready-for-agent | completed |
| [W04：从界面任务摘要安全核对与恢复原任务](../workflow-reliability/issues/04-task-summary-recovery.md) | ready-for-agent | completed |
| [W05：明确制作覆盖并验证保留要求](../workflow-reliability/issues/05-production-scope-preservation.md) | ready-for-agent | completed |
| [W06：完成一个小界面的真实创作交付闭环](../workflow-reliability/issues/06-complete-interface-delivery.md) | ready-for-agent | completed |
| [W08：当前核心流程与证据文档同步](../workflow-reliability/issues/08-implementation-acceptance-docs.md) | ready-for-agent | completed |
| [X01：统一导航与上下文承接](../workspace-unification/issues/01-workspace-navigation-context.md) | ready-for-agent | completed |
| [X02：文字与截图创作统一](../workspace-unification/issues/02-unified-text-screenshot-creation.md) | ready-for-agent | completed |
| [X03：组件分析与清单编辑统一](../workspace-unification/issues/03-unified-analysis-and-component-list.md) | ready-for-agent | completed |
| [X04：素材与参考图管理统一](../workspace-unification/issues/04-unified-assets-and-references.md) | ready-for-agent | completed |
| [X05：风格保存与正式定稿统一](../workspace-unification/issues/05-unified-style-management.md) | ready-for-agent | completed |
| [X06：清单组件制作、复用与装配统一](../workspace-unification/issues/06-unified-component-production-assembly.md) | ready-for-agent | completed |
| [X07：组件局部修订与候选版本管理统一](../workspace-unification/issues/07-unified-component-revision-candidates.md) | ready-for-agent | completed |
| [X08：指定范围同步组件版本](../workspace-unification/issues/08-scoped-component-version-sync.md) | ready-for-agent | completed |
| [X09：制作经验管理归入组件制作](../workspace-unification/issues/09-production-experience-management.md) | ready-for-agent | completed |
| [X10：重新设计与整体外观修改统一](../workspace-unification/issues/10-unified-redesign-scene-appearance.md) | ready-for-agent | completed |
| [X11：风格复用创建与上传换风格统一](../workspace-unification/issues/11-unified-style-reuse-restyling.md) | ready-for-agent | completed |
| [X12：批量导入与界面创作统一](../workspace-unification/issues/12-unified-batch-import-creation.md) | ready-for-agent | completed |
| [X13：批量组件分析与制作统一](../workspace-unification/issues/13-unified-batch-analysis-production.md) | ready-for-agent | completed |
| [X14：任务中心与原任务恢复统一](../workspace-unification/issues/14-unified-task-center-recovery.md) | ready-for-agent | completed |
| [X15：单项与批量删除恢复统一](../workspace-unification/issues/15-unified-deletion-restoration.md) | ready-for-agent | completed |
| [X16：工程操作与完整备份恢复统一](../workspace-unification/issues/16-unified-project-operations-portability.md) | ready-for-agent | completed |
| [X17：完整工作流与旧入口收口验收](../workspace-unification/issues/17-workflow-integration-entry-closeout.md) | ready-for-agent | completed |
| [X18：按当前界面选择组件处理范围](../workspace-unification/issues/18-current-page-component-scope.md) | ready-for-agent | completed |
| [X19：批量组件处理快速选择界面](../workspace-unification/issues/19-quick-page-selection.md) | ready-for-agent | completed |
| [X20：导入界面图片选择](../workspace-unification/issues/20-imported-image-selection.md) | ready-for-agent | completed |
| [X21：提交前选择Codex项目提示](../workspace-unification/issues/21-codex-project-required.md) | ready-for-agent | completed |

## 核对依据

- [发布前逐票字段与摘要](evidence/ticket-status-before-publication-20261112.json)：原 138 票的状态及文件摘要。
- [发布后状态核验](evidence/ticket-publication-validation-20261112.json)：149 票统计、旧票内容保护、新票依赖与故事覆盖、链接检查。
- [任务索引](ticket-proposal.md)、[范围映射](existing-task-reconciliation.md)与[正式规格](spec.md)说明新任务边界。

后续实施时，先更新对应票的实际进度和证据，再据此同步本总览。满足该票全部适用验收后才填写完成 Resolution；暂停、受阻、未验证和额度用尽分别记录。
