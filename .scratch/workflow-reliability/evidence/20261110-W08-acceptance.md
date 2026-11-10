# W08 当前核心流程与证据文档验收

日期：2026-11-10。任务：[08](../issues/08-implementation-acceptance-docs.md)。工作分支 `codex/ot-w08-20261110`，发布基线 `1c15370e727f01ad49293ada5c40b8175c164d61`；范围为当前文档与已有证据复核。当前总览见[实施与验收索引](08-implementation-acceptance-status.md)。

## 逐项验收

| 本票条件 | 核对结果 | 依据 |
| --- | --- | --- |
| 当前核心流程与分类证据 | 通过。按设计确认、代码实现、受控行为、实际浏览器、真实宿主、真实图片、视觉质量及完整体验分别记录，保留采集版本和适用边界。 | 当前索引“核心流程”及“分类证据及完整体验边界”；[奖励最终验收](../execution/reward-takeover-20261109/25-final-acceptance.md)；[专项矩阵](../../unified-project-coordination/evidence/06-acceptance-matrix.md)。 |
| 批次、审批、页级收尾、恢复与主聊天组织 | 通过。业务批准与平台审批独立；主聊天统一协调、原请求恢复、唯一页级文字负责人及素材/整屏分层完成有明确说明，当前决策可定位。 | [ADR-0008](../../../docs/adr/0008-current-chat-coordination.md)为当前决策；ADR-0003/0006保留原理由并指明0008优先；ADR-0007保留实际基线和原数据影响。 |
| 固定版本、实际操作与R01–R08 | 通过。R01–R06复用各完成票，R07开放，R08按独立文档条件判断；1062与1471原完整运行、失败及中断、专项与奖励真实操作分别留存。 | [原固定验收](09-final-integration-check.md)、[奖励全量元数据](../../reward-solid-alpha/evidence/full-regression-07-run.json)、[操作记录](../execution/reward-takeover-20261109/experience-log.md)及各原票。 |
| 插件状态与后续责任 | 通过。插件当前限定单文字调查不构成完整比较；保留本地4325入口，工作流07沿画布02直接前置继续核对完整链路和收益，并负责后续最终插件结论。 | [工作流07](../issues/07-plugin-entry-comparison.md)、[受限调查](07-plugin-entry-investigation.md)、[20项方案](../../spec-ticket-revision/review-plan.md)。本票没有新增该依赖。 |
| 历史、其他规格与结构 | 通过。旧索引完整正文按历史阶段保存，原票评论完整保留；不改其他票、总索引、适用映射或规格正文，不推广奖励样本结论。编号、标签、依赖与链接按当前发布规则核对。 | 当前索引“2026-11-06历史快照”、本票历史Comments及下述只读核验。 |

## 代码静态定位

代码核对用于确认文档描述对应现存入口和门禁，不作为本次运行通过证据：

- [current-session.js](../../../src/editor/current-session.js)：当前会话挑战、真实主聊天选择/创建、独立核验、原operation及未知保护；[current-session-delivery.js](../../../src/bridge/current-session-delivery.js)：原requestId冻结信封、受限唤醒和唯一领取。
- [batch-authorization.js](../../../src/editor/batch-authorization.js)：冻结业务范围、`platformApproval: independent`、原职责及结果归属校验。
- [page-closeout.js](../../../src/editor/page-closeout.js)：唯一`component-coordinator`、实际观察、清单文字关联与原请求、人工编辑保护、`needs_adjustment`/`complete`分层状态；[scene-assembly.js](../../../src/editor/scene-assembly.js)承接装配。
- [server.js](../../../src/editor/server.js)：现有current-session、批次、alpha-single、assembly及prepare-export公开路由；[page-export.js](../../../src/editor/page-export.js)保留素材原字节、具体版本、布局、预览与备份交付；[unstarted-batch-retirement.js](../../../src/editor/unstarted-batch-retirement.js)保留未开始批次的明确停止边界。
- [插件server.mjs](../../../plugins/layerscene/server.mjs)：三个限定工具`layerscene_read_target`、`layerscene_submit_text_edit`、`layerscene_request_state`，`hostIdentity: unverified`及scope提交门禁；完整任务能力继续由07实际比较，不从静态目录推定。

## 只读验证与结果

本票采用 `tdd` 的公开行为及证据边界约定；纯文档复核不新增测试，不运行真实业务、聊天、图片工具、产品服务或插件操作。历史软件测试按原固定版本复用，本次不将其写为并行增量的全仓回归。

原[文档核验脚本](../execution/check-acceptance-docs.mjs)冻结于旧规则：`spec.startsWith(10383a9原规格)`、只追加“当前实施与验收进度”附录、仅匹配无加粗`Status:`，并硬编码07依赖06、08依赖07。当前已发布规格正文及加粗字段合法，07直接前置改为画布02、08无前置，因此未把运行旧脚本作为本轮验收条件，也未修改该历史脚本。

本次通过 `node --input-type=module` 的标准输入执行独立只读断言，退出0：7份本次文档、174个本地链接全部可解析；01–08标题编号与`ready-for-agent`标签、R01–R08对应及Resolution逐项核对；07明确依赖画布02、08无前置；旧索引正文仅增加历史层级标签，原评论逐字保留；规格、适用映射及总索引与发布基线内容保持。奖励产物JSON为14项pass、missing空，固定全量元数据为1471/1471、exitCode0、sourceClean/headUnchanged均true。`git diff --check`退出0。本次没有重跑1471项历史测试。

交付前以中文合并说明同步 `codex/open-tasks-integration-20261110` 最新 `62c9aa2b`，合入六份任务协调与原状态快照记录，产品代码未变；随后定向复核本票七份文档、174个本地链接、历史保留、当前状态及原固定证据，全部通过。

## 真实限制与后续对象

没有待root补验的本票文档条件。集成后的总索引与适用映射状态由root统一同步；其他执行者的新证据沿对应任务维护。

插件完整比较、其他创作起点、多图调度、局部版本及核心综合体验继续沿各自票开放条件判断。专项5层整屏`revise`、历史alpha质量失败、violet边界参数审计缺失，以及旧浏览器events不完整保持原边界。奖励7层整屏通过独立成立，底图/蒙层原`unreviewed`、C01轻微色阶提示、child完整回合未读出、下载事件未确认、真实源目录离线恢复未实测及主动耗时缺项如实保留，不以本次文档完成消除这些限制。
