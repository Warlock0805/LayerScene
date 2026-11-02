# 33：聊天归属与路由验收

记录日期：2026-11-02。任务30–33已按下述验证边界完成。确定性补充提交为 `d524d77ee1aa4b6a92ab8c4aff64946d50f74e39`，审查修复与同址服务基线为集成提交 `24e4a89908384fe58f41ffd46192761231e8259a` 及后续业务进度反馈修正；真实工作台使用 `http://127.0.0.1:4325/`。原始记录与主代理实际工具转录的汇总入口为外部 `root-final-live-evidence.md`。

## 验收矩阵

| 范围 | 实现 | 确定性验证 | 真实验证 | 待完成 |
| --- | --- | --- | --- | --- |
| 既有工程与素材保全 | 同址升级前保存工程，保留原始素材及制作记录 | 原请求、批准与预算保护见30–32测试 | 保存12工程21 PNG后同址升级；原10工程全部非conversationBindings顶层字段深相等，含revision、请求、批准、预算、风格和历史；16 PNG摘要保持；A最终revision251、B最终revision17 | — |
| 项目选择与首次规划聊天 | 真实目录选择local项目，首次任务单次创建并持久绑定 | 项目目录认证、选择门禁、并发许可、等待后原输入提交通过 | A/B均选 `ab321b9f-c672-447a-87b3-13efdb30a346`；B规划/编辑经list_threads核对；A规划及两个编辑聊天取得精确原生项目归属设置回执；五个绑定在升级重开后保留 | — |
| 两工程、两界面隔离 | 工程/角色/持续界面决定目标，不按名称判断 | 两工程均选同一Codex项目，5个规划/编辑绑定分别路由；跨工程结果被拒绝，原工程保留 | A分析及B两次分析completed/applied；A三条及B三条编辑均认证形成各自页面candidate；跨工程输入草稿隔离由主代理实际工具转录确认 | — |
| 同界面长期复用与版本 | 重新设计版本延续持续界面；独立同名页另立身份 | 多次编辑、规划后返回原编辑、另存版本、冷重开后的显示名称变更均复用原绑定 | A原页与既有重设计另存版本两条业务复用第一编辑聊天，独立界面使用第二编辑聊天；B三次编辑复用同一聊天，后两次布局候选未采用 | — |
| 按需创建与手动操作 | 打开、上传、保存、手动编辑走工程服务 | 五类入口按角色等待；手动操作、参考上传及冷重开不增加创建 | B先手动编辑和上传，首次规划前无聊天；最终原生创建数5，浏览、恢复、保存重开及草稿切换保持原绑定；首页入口禁用、打开工程可用 | — |
| 规划与编辑往返 | 规划结果保留页面/输入摘要，交接包含工程文件、规划版本与绑定 | 同界面编辑→规划→原编辑；handoff包含新清单版本及规划绑定 | A/B首次分析有实际看图与SHA证据；B编辑后重新分析e78ee358在原规划聊天completed/applied形成v2，随后7447a32e回原编辑聊天completed/candidate，handoff包含v1及v2摘要 | — |
| 候选、采用、撤销与重开 | 回写先形成候选，采用沿用撤销历史 | 动态目标的文字候选比较、采用、撤销、重做和冷重开保持；错误工程结果受保护 | B文字候选实际预览、采用、undo、redo、保存重开保持“立即领取”/X24；后两次X32/X25候选保留未采用，当前工程受保护；A三条候选保留原页面范围 | — |
| 异常与恢复 | 保留当前绑定；接续仅影响新请求；未知创建核对原操作 | 不可用项目恢复、未知创建、落盘中断、明确接续、冷恢复、旧凭据迟到回写及预算保护通过；候选目录错误可原操作纠正 | B内部分析等待经同址升级后恢复原reserved请求；完整目录原操作恢复completed；本轮宿主目录挂起的精确新建聊天经真实原生归属工具回执完成绑定 | 真实宿主故障注入及接续为后续环境覆盖，非本票阻断 |
| 删除恢复及独立副本 | 恢复沿用原身份；副本清空活动绑定并保留历史来源 | conversation-bindings及host-routing既有覆盖通过 | A正式backup/import副本有自己的规划/编辑聊天；012实际软删除恢复后6层及原编辑聊天保持，最终快照7页、deletedPages=[]；A/B正常重开保留归属 | — |
| 原skill、工具与素材就绪 | 初始化只登记身份和读取交接，图片调用上限0 | 初始化imageCalls为0；等待不建立组件任务；原任务批准/预算不重置；沿用原skill隔离与交付协议 | 新聊天实际读取既有资料；规划view_image与SHA核对成功，编辑认证回写成功，A原生打开navigated=true；B最终0制作任务，本轮图片调用0 | 新图片质量沿用既有独立证据；新增质量样本另审范围及预算 |

## 确定性验证

公共边界沿用已确认的工程HTTP、真实前端模块及持久工程冷重开；外部Codex目录、创建和回写使用明确的受控宿主替身。全部使用独立临时目录与随机回环端口，不访问产品4325、真实桌面聊天或图片服务。

执行 `node --test --test-reporter=tap test/editor/host-routing.test.js test/editor/conversation-bindings.test.js test/editor/codex-editing.test.js`：40项通过、0失败。其中host-routing为22项，conversation-bindings为8项，codex-editing为10项；不与30–32历史计数累加。

本票新增4项：

- 候选目录错误首次返回400；原operation、claim及摘要下纠正后应200，候选列表可读，工程无绑定变化且没有新增创建。
- 两个同名工程显式选择同一Codex项目；同工程两个同名界面及另一工程分别取得独立编辑目标，两份规划分别进入各自规划目标。动态编辑候选只修改原页面，采用、撤销、重做及冷重开保持。
- 同界面另存重新设计版本后复用原编辑聊天；外部持久工程的页面显示名称改变后冷重开仍使用原身份。独立同名页保持另一持续界面身份。
- 已选项目从宿主目录暂时消失时，正式业务拒绝并保留原绑定、输入与画布；恢复目录后同一requestId只向原编辑聊天投递一次，不增加任务或额度。

候选目录故障采用红→绿验证：修复前同操作合法纠正返回409，违反独立预期200；将聊天目录校验放在结果摘要冻结之前后，该项1/1通过。已保存的有效结果仍受摘要冲突保护。其他新增测试补已有行为的跨边界回归，不以测试准备错误或网络沙箱失败作为产品缺陷证据。

集成提交 `24e4a89` 的审查修复验证见[聊天工作台上下文与工程修订一致性](chat-routing-review-fixes.md)：定向组一68项、组二39项，共107项不同测试通过，包括独立Edge绘制及返回画布；新增7项覆盖项目选择后导出、跨工程/页面草稿与请求隔离、等待上下文和精确新建聊天的原生项目归属证据。主代理已向原审查者复核三项P2，确认可关闭且无阻断。上述107项与本票40项含重叠，分别记录，不累加。

## 真实证据索引

原始文件位于 `C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/chat-routing/`。以下仅保留身份与状态索引；凭据、claim及完整私有消息不进入本报告。

| 原始记录 | 可核对事实 |
| --- | --- |
| `preservation-v31/upgrade-preservation.json` | 12工程21素材升级前快照 |
| `preservation-review-fixes/upgrade-preservation.json` | 审查修复升级前保存12工程21原始PNG，主代理随后在同一4325重启服务 |
| `original-projects-after31.json` | 原10工程16 PNG及所列状态全部保持 |
| `controlled-workspaces.json` | A=`61c42cb2-8b94-431c-a721-5f0955c1177d`，B=`40608ee8-8742-4355-b93c-c6372f000b85` |
| `b-planning-create-tool-raw.json` | 真实create_thread返回threadId=`01a19c02-dc82-7660-b071-785dccd2b2e2`、hostId=`local` |
| `b-planning-host-result.json` | 实际核对Codex项目 `ab321b9f-c672-447a-87b3-13efdb30a346`；工程B、planning角色、interfaceId=null |
| `b-bound-analysis-sent.json` | B规划current已持久绑定；单条原分析requestId=`130397bc-42e4-4ce4-afc4-622eb79549d3`、status=submitting；界面编辑current仍为空 |
| `b-editing-create-tool-raw.json`、`b-editing-host-result.json` | B编辑threadId=`01a19c05-efbf-73d2-b59a-a7082c0fd3dc`，editing角色、interfaceId=`00bf1483-e003-4b43-a647-4cf0b06e5308`，同Codex项目/local |
| `a-planning-create-tool-raw.json`、`a-planning-host-result.json`、`a-planning-native-project-assignment.json` | A规划threadId=`01a19c13-3690-7940-bf30-505d702b2955`；真实创建及原生设置到所选项目的回执保全 |
| `a-editing-one-create-tool-raw.json`、`a-editing-one-host-result.json`、`a-editing-one-native-project-assignment.json` | A第一界面编辑threadId=`01a19c22-5325-7ce1-bad0-b003e96db61a`，interfaceId=`212f0f0a-1ad6-44ce-b4e2-dc4fa61e9c4b`，原生move_thread_to_project成功 |
| `a-editing-two-create-tool-raw.json`、`a-editing-two-host-result.json`、`a-editing-two-native-project-assignment.json` | A第二独立界面编辑threadId=`01a19c23-c178-7cc0-b818-de10be42aa3f`，interfaceId=`bc8f7a14-e2f2-4ecd-845c-08fc5fc0e1b4`，原生move_thread_to_project成功 |
| `b-two-chats-progress-snapshot.json` | B规划真实回合 `01a19c03-5ec7-7f60-b805-9d6558d8722c` 完成，报告实际看图、SHA核对、HTTP200 completed/applied、三件清单及图片调用0 |
| `b-real-analysis-completed-editing-sent.json` | B工程revision=10；原分析completed/applied，源回写local；三项actual-image-review均使用原参考SHA `78d622892a18b4ab51a5ac98af4ce38b4b41651c38aca8dc3b37d8a06d53d42e`；文字请求 `6d74889f-ef31-48fa-b9d5-79e4c86b6374` 已completed/candidate |
| `b-candidate-preview.png` | 实际工作台在原位置显示“立即领取”预览、候选待采用及返回当前显示入口 |
| `b-real-candidate-adopted-saved.json` | B工程revision=13，原对象 `699c69d7-2f73-4fa8-be07-1c2629f9f107` 文案为“立即领取”，x=24/y=24；候选 `a24a73f3-6bb0-4682-aaf0-20f9192fd8f2` 为adopted |
| `actual-request-results.json` | A分析 `5aade7c3-50e2-4840-b493-dc2873d2e1f2` completed/applied；A三条编辑和B两条编辑均completed/candidate，含各自targetThreadId、pageId、result及认证source |
| `a-after-review-upgrade.json` | A在审查修复升级后revision=249，7页；原页386、重设计页334及原内容版本6f4均属同一interfaceId，第一编辑聊天保持；独立页012的另一编辑聊天保持 |
| `b-after-review-upgrade.json` | B升级后revision=14，文案“立即领取”保留；原分析completed/applied，两条编辑均completed/candidate并指向同一编辑聊天 |
| `original-projects-after-review-fixes.json` | 2026-11-02T12:10:49.601Z核对原10工程16 PNG，allPreserved=true，页面、删除页、组件版本及所列制作/风格/重设计状态保持 |
| `a-restored-chat-ax.txt` | 固定4325实际恢复后，当前独立界面显示原规划与“奖励预览 · 项目风格 · 界面编辑”名称，页面请求仍可见；实际软删除/恢复及6层/原素材对照由主代理汇报 |
| `b-isolated-reopened-ax.txt` | 固定4325重开B后，当前对象属于B/页面1，显示两条本工程“已收到回复”记录；文案“立即领取”和X=24由工程快照及主代理重开观察交叉核对 |
| `b-select-project-export-ax.txt` | 选择项目后工程仍可选中对象且两条原请求保留；主代理实际完成导出，按实际报告记录为部分交付，该增量树本身不证明全部资源完整导出 |
| `a-open-chat-native-raw.json` | 原生打开聊天返回navigated=true；对应宿主管理认证completed/HTTP200由主代理实测确认 |
| `chat-workbench-final.png` | 4325实际A独立界面与项目/规划/当前界面编辑归属同时可见，工作台保留返回画布及连接恢复入口 |
| `chat-workbench-final-v2.png`、`chat-workbench-final-full-ax.txt` | 最终实际截图及disableDiffing完整树，显示作用工程、当前页面版本、已选Codex项目、规划与当前界面编辑入口及返回画布；完整树不与其他增量AX混用 |
| `b-final-planning-return-project.json` | B最终revision=17；2条分析completed/applied，3条编辑completed/candidate；重分析 `e78ee358-b3d8-469d-a2ae-c5051243ebf9` 使用原规划聊天，第三编辑 `7447a32e-4680-4584-859d-f1d54419974c` 使用原编辑聊天；当前“立即领取”/X24、制作任务0 |
| `a-final-live-project.json` | A最终revision=251，恢复后7页，deletedPages=[]；独立页012仍6层，第一界面原页/重设计/原内容版本与独立页保持原绑定，历史请求与原制作记录保留 |
| `original-projects-complete-fields.json` | 原10工程全部顶层key深相等比较，10条记录均为changedFields=[conversationBindings]、protectedUnchanged=true，覆盖原revision、全部请求、批准、预算、风格及历史 |
| `root-final-live-evidence.md` | 主代理固定4325实际工具转录与证据索引汇总：5个聊天、A/B认证业务、B规划往返、候选采用恢复、草稿隔离、页面恢复、原生打开、部分导出及验证边界 |

## 真实操作与证据边界

A/B的五个聊天均为本次验收真实新建。B由主代理通过list_threads核对实际项目归属。A宿主目录操作挂起后，主代理只对本次新建的三个精确threadId使用原生 `move_thread_to_project` 设置到已选项目，并保存对应原回执；该外部操作与创建返回分别记录，不能据此推定创建工具自动完成了项目归属。

B规划的原requestId、输入摘要、回写source与清单版本可以逐项对应。工程快照中的 `continuousCreation.analyses[0].status` 仍为 `submitting`，而权威 `referencePlanning.requests` 已为 `completed` / `applied`；报告据认证业务请求与清单结果判断分析完成，不将两处状态混写。

B文字候选的请求、编辑聊天、页面、对象及采用记录互相对应。采用前工程快照中的当前文案仍为“领取”，原位置预览显示“立即领取”；采用保存后当前文案变为“立即领取”，原位置及样式保持。主代理实际执行undo、redo、保存、重载；升级后工程快照仍为“立即领取”、X=24。第二布局请求 `3840c8d4-ff4e-4e1c-8bf4-84f5f595c49d` 在同一编辑聊天返回X=32候选，保持未采用。

A实际分析的三项观察均为 `actual-image-review`，原参考SHA为 `2e65f2397f2447eb7e39f9d6361f2711ea05a4d308ee8627d82e9281fd9715eb`。A原页 `386f710b-a674-4e0a-aadf-a4257c47c15c` 的请求 `6860c8db-c4bd-44ab-90f2-fd769564d5bc` 与既有重设计版本 `334d4bf2-5dbb-4b0e-9339-6de8f4b25cbd` 的请求 `2b99f72d-cfd8-454c-ac89-03d87d86dbbf` 同投第一编辑聊天；独立页 `012dcbf2-e9ff-4778-b414-66318db8e268` 的请求 `88535bbc-f53b-46f3-945a-1df7c4740546` 使用第二编辑聊天。三者均认证形成原页面候选。该实测验证已有来源关系的另存版本复用，不声称本轮新制作了一套界面素材。

主代理在升级后的工作台实际执行跨工程草稿隔离：B输入“B工程独立草稿验证，暂不提交。”后切到A，A没有该草稿；回到B原文恢复。首页聊天入口禁用。B已选项目确认后的导出成功保存到受控工程 `exports/ad9137d9-581e-4b43-90bf-997b32d6c0f7`；该工程只有独立文字，三件图片尚未制作，产品如实显示部分交付。部分AX为差异快照，导出完成依据主代理实际工具转录及 `root-final-live-evidence.md`，不把差异树或本次导出作为新图片质量证据。

B重新规划请求 `e78ee358-b3d8-469d-a2ae-c5051243ebf9` 在原规划聊天完成，清单v2摘要为 `1eb8b1a6ff7288057a2293389926f92fec3b1c4bb10dd5c64f7faa3949905467`。返回编辑请求 `7447a32e-4680-4584-859d-f1d54419974c` 的交接冻结revision=16、原规划与编辑binding及两版清单摘要，原编辑聊天认证返回X25候选，保持未采用；最终revision=17仍为原“立即领取”/X24。

故障注入、页面显示名称变更兼容及明确接续属于确定性测试；真实宿主故障和原生接续的额外环境覆盖不阻断本次收口。新聊天初始化及实际零图片规划/编辑证明资料读取和认证回写通道就绪，原skill图片执行约束与历史预算保护沿用已有证据；本轮新增图片调用0，不为就绪检查运行新的图片任务。任务30–33据此完成，图片质量仍以原有效独立证据为准。
