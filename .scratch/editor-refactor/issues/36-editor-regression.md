# 36: 编辑器全量回归与工程复验

**What to build:** 复核重构后的真实操作路径、保存数据和最终产物，汇总审查发现、修复与复验结果。

**Blocked by:** 汇总验收依赖工单 30–35，其他回归可先行。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 1–51

- [x] 按规格逐项复查入口、版本归属、并发保存、历史、任务、组件、适配及交付。记录发现的问题、影响、处理依据和对应回归，复核工单 30–35 的证据。
- [x] 对照起点 `65f143ac` 下 `test/` 内的 168 个 `.test.js` 文件，纳入后续新增测试并单列 `test/chinese-commits.test.mjs`。记录集成版本、命令、环境、文件数、通过、失败、取消与跳过数，列出条件跳过原因及专项补验结果。
- [x] 在 `http://127.0.0.1:4325/` 核对实际运行版本和目标工程。复验受影响入口、操作反馈、失败或取消、返回与重开，按具体版次比对画布、任务、回执和导出。记录工程修订及可复核证据。
- [x] 分别汇总本轮实机、隔离自动化和历史证据，列明尚未验证的场景与剩余风险。修复后复跑受影响路径并核对最终集成结果。

## Comments

### 2026-12-14 · 用户故事 1–51 复审

首轮审查范围从 `65f143ac` 到 `a787d2df`。下表按用户入口列出影响操作、数据归属和交付的检查点。工单链接保留验证环境与原始记录，测试名对应 `test/editor/<名称>.test.js`。

| 故事 | 入口与审查结论 | 依据与关联测试 |
| --- | --- | --- |
| 1–4 | 工程列表、自动重开及恢复副本默认进入图版。显式分层、任务和回执链接优先定位指定对象。两个窗口分别保留界面、视口和选择，未绑定聊天仍能本地编辑、保存和备份。 | [07](07-reopen-and-locate.md)、[30](30-batch-workspace-navigation.md) · `codex-canvas-open`、`two-workspaces-browser` |
| 5–9 | 顶部返回可取消，左栏排序、筛选、折叠和界面管理保持当前选择。「查看更多」定位采用与适配依据。窄窗从全屏工具退出时核对焦点，迟到回执不抢走当前输入。 | [08](08-workspace-layout.md)、[30](30-batch-workspace-navigation.md) · `workflow-workspace`、`two-workspaces-browser` |
| 10–14 | 从文件、目录或附件预览来源、业务状态与容量。重复登记沿用原界面，异状态分开。素材重定位核对内容，失败项单独重试。撤销早前编辑保留后来导入的界面、素材与批次记录。 | [02](02-batch-import-undo.md)、[12](12-asset-management-and-import.md) · `batch-image-import`、`import-preview-browser` |
| 15–18 | 保存回执只覆盖提交修订。旧窗口拖动或换图遇到冲突时保留输入，重试只应用所改字段。排队期间直接删除、重做删除均须拦截并定位原任务。删除工程默认保留备份，清理须另核归属。 | [01](01-project-save-conflicts.md)、[03](03-delete-redo-protection.md)、[33](33-edit-and-task-state.md) · `project-save-contention`、`image-version-layered`、`current-session` |
| 19–23 | 新原图独立起步，节点连线对应直接输入。折叠后仍能定位，详情区分采用版与最新保存版。单图和对比冻结打开时的版次，独立网页接续保持左右顺序与画幅。 | [09](09-node-cards-and-actions.md)、[10](10-fullscreen-image-comparison.md) · `image-version-original`、`image-version-compare-browser` |
| 24–26 | 「界面设计」区分文字、原图、换风格、重新设计及批量范围。「风格」按版次保存规则和参考图。切换重新设计方案时曾沿用前一方案提示，`9bba0510` 改按当前方案的批准、视觉审核、清单和采用记录恢复状态。 | [13](13-style-management-and-reuse.md)、[14](14-single-interface-design.md) · `saved-styles`、`scene-redesign`、`restyle-workflow` |
| 27–30 | 节点续作固定原始输入与要求。多处局部重绘按原像素坐标核对，选区并集外逐像素一致。版本窗口分别核对采用、返修和交付定稿。仅移除无保护引用的末端节点，撤销恢复原连线和位置。 | [11](11-version-history-and-review.md)、[16](16-node-edits-and-regions.md) · `image-version-edits`、`image-version-adoption` |
| 31–33 | 主动提交时检查连接，核对目标、调用上限和停止条件。九图分两轮读图，首轮七张加风格参考，次轮补齐两张。区分本地登记、名额释放后的实际派发和逐项回写。 | [18 真实派发](18-nine-image-dispatch.md)、[34 受控复验](34-dispatch-and-workbench.md) · `batch-visual-creation`、`current-session` |
| 34–38 | 从工程任务按请求定位阻塞原因、暂停、停止和恢复。服务中断须明确接续，迟到或重复回执按原执行去重。执行回合缺失时仍核对委派记录，历史可查则保留占用。「更多」保留原对话、绑定与订阅入口。 | [24](24-connections-and-legacy-projects.md)、[33](33-edit-and-task-state.md)、[34](34-dispatch-and-workbench.md) · `task-recovery`、`image-occupancy`、`current-session` |
| 39–41 | 「组件观察」按来源版次核对成员边界、独立文字和清单修订。批量分析曾停在提交时状态，`dc6be9cf` 改按原请求刷新，并修复同名路由遮蔽旧批次登记与查询。复用合格 PNG 明确零新增调用，重复接续定位同一还原稿。 | [19](19-component-observation-and-list.md)、[20](20-component-production-and-restoration.md)、[30](30-batch-workspace-navigation.md) · `batch-component-production`、`image-version-restoration` |
| 42–43 | 工程分层可切页，节点分层固定发起版次。两处按同一组图层核对编组、锁定、显隐、换图和单层导出。换图默认只改选中实例，显式同步须重新核对预览范围。 | [21](21-shared-layer-editor.md)、[22](22-text-image-and-layer-export.md)、[33](33-edit-and-task-state.md) · `image-version-layered`、`export-browser` |
| 44–46 | 自动保存后仍能撤销删除、重做和重开。普通保存更新当前节点，另存建立独立后继。旧缩略图迟到不能覆盖最新布局。分层纠偏只关联确认时的请求和修订，任务及单页导出分别显示复验与原审核。 | [31](31-layer-alignment-review.md)、[32](32-4k-save-responsiveness.md) · `batch-visual-creation`、`image-version-layered` |
| 47–49 | 「预览不同屏幕尺寸」把三画幅确认绑定到所选保存版。单页导出、联调预览与正式双交付分别核对范围。独立重开美术包，仅用程序包还原三画幅。缺件、内容变化或错版时保留历史回执并标出受影响包。 | [04](04-delivery-file-verification.md)、[23](23-screen-adaptation-and-dual-delivery.md) · `batch-workbench-component-assets`、`batch-workbench-program-delivery` |
| 50 | 旧链接和恢复副本按原批次、清单及审核凭据接续。桃园活工程已改选图版，改用与采样摘要一致的修订 900 副本。审核原 PNG 核对字节，装配与交付图按可见边界逐像素核对。 | [34](34-dispatch-and-workbench.md)、[35](35-historical-fixtures.md) · `batch-workbench-resume`、`portable-project` |
| 51 | 分开核对工程打开、空闲刷新、大画布交互和连续保存。`d9e39988` 减少重复加载与合成。两轮 4K 最大帧间隔及最新缩略图耗时均下降，仍观测到一次超过 50 ms 的帧间隔。首屏和服务耗时未见稳定改善。 | [26](26-project-open-and-idle-performance.md)、[27](27-canvas-and-history-performance.md)、[32](32-4k-save-responsiveness.md) · `project-open-performance`、`image-version-performance` |

#### 跨入口的数据一致性

- **版本复用与同步。** 读取原 PNG 和审核档案时持有工程写锁，会阻塞撤销新增页面。`94e8abb7` 让同工程版本操作按提交顺序执行，耗时读取期间释放工程写锁，提交前重新校验来源、目标及冻结范围。`pages-reuse` 与 `version-sync` 覆盖慢读取期间撤销、重复放置、操作标识冲突及目标变化。
- **风格继承。** 旧工程风格迁入全局库后标识改变，继承结果可能被误计为独立风格。`6e3be24b` 按原工程、旧风格标识和冻结参考摘要归并来源。`production-experience-http` 核对两个继承方向，同源证据晋升通用经验时返回 409，保留原反馈和待审版本。
- **已有素材交付。** 整屏预览提取为 `pagePreviewSource` 后，原摘要配对无法加载当前渲染器。`fbc2fbc6` 新增经核对的配对并保留三组历史配对。[25](25-retire-duplicate-workflows.md) 对应的 `codex-plugin`、`codex-plugin-panel` 核对隔离 Edge 面板预览、摘要不匹配拒绝、原素材与文字布局。恢复副本从「编辑工程分层」实际撤销、重做、保存，冷重开后比对导出 PNG 字节及两条独立文字。

#### 旧测试的核对口径

- `93fa14e5`、`6efe64e7`、`e677762a` 按实际分组、图序、冻结路径和摘要区分原图与外观参考，分别核对预检与正式提交。
- `38382d36`、`643b9732`、`8427d1bd`、`c37348be` 按原请求等待组件预检、清单与批次交接，检查主聊天对应关系、工程目录恢复、迟到回执与剩余额度。
- `f8ba2b78`、`93c0f26c`、`6ad16958`、`03e6f391` 补齐面板依赖，按实际分层入口、详情就绪状态、冲突处理与关闭后的焦点核对。历史临时目录的限定规则、16 项实物用例与原件摘要见[35](35-historical-fixtures.md)。

#### 九图工程实机记录

[工单 31](31-layer-alignment-review.md)记录 `3d513794` 在 [4325 编辑器](http://127.0.0.1:4325/) 的结算页复验。重启前后 7 个工程共 837 份文件摘要一致。取消预览保留修订 123，确认后重开为 124，仅该工程的 `project.json` 有变化，九页布局、组件版本和原审核依据保持一致。两条原任务仍需修订，任务与单页导出均显示 3 层复验已确认，正式交付资格另核。[原九图与单次修订](18-nine-image-dispatch.md)累计使用 10 次，本轮复验新增生图 0 次。

### 2026-12-14 · 对话返回、窄屏菜单与运行版本

- **工程对话返回后保存。** 分析任务独立写回会推进工程修订，返回后立即保存可能误报冲突。`351adae0` 让保存等待当前工程的核对结果。仅当工程已落盘、对话发生变化且其他内容一致时同步对话与修订。另一窗口修改文字后仍提示修订冲突，明确核对后才能继续保存。`project-dialogue-process` 以独立进程核对 Esc 返回、立即保存、并发编辑和任务归属，20 项通过。
- **窄屏工程菜单。** 长标题和按钮换行后，「更多」在 380 × 800 窗口向左超出 268 px。`abc0ac27` 调整菜单定位与滚动范围。`two-workspaces-browser` 在菜单修复后复验 17 项通过，其中一项在图版与分层两种模式分别覆盖 320 × 480、360 × 360、380 × 800、680 × 420、681 × 420、1440 × 900。12 个场景核对菜单边界、滚动到底、实际点击工程对话和返回。
- **产品服务。** [本地编辑器](http://127.0.0.1:4325/) 经 `353de0be` 重启，随后按 `3458234a` 核对服务返回的 10 份脚本与样式，摘要均与仓库文件一致。380 × 800 实测菜单左上角为 (38, 169)，宽高 330 × 623 px。点击工程对话后按 Esc，焦点回到 `project-more-toggle`。按 Esc 关闭纠偏预览（`#layer-layout-dialog`）后焦点回到 `layer-layout-review`，九图工程仍为修订 124。420 × 900 图版实测点击定位原图，从「更多」进入工程对话，点击返回后焦点落在 `project-more-toggle`，工程文件摘要保持一致。

### 2026-12-14 · 全量回归与分批复验

Windows、Node v24.22.2、Edge 159.0.4402.55。初轮从 `65f143ac` 启动，运行期间陆续合入修复。168 个 JS 测试文件的 TAP 报告共 2,447 项，2,347 通过、61 失败、9 取消、30 条件跳过，包含文件中止记录。`test/chinese-commits.test.mjs` 单列运行，3 项通过。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-reporter=tap --test-concurrency=3 'test/**/*.test.js'
node --test --test-reporter=tap test/chinese-commits.test.mjs
```

按 `git ls-files 'test/*.test.js' 'test/*.test.mjs'` 输出顺序从 0 编号。复验采用同一浏览器环境，以 `node --test --test-reporter=tap --test-concurrency=1` 加对应文件串行分批运行，保留初轮适用的后段结果。下表按最终用例范围计入子测试，中止文件用完整复跑替代，重复运行只记一次。

| 文件序号 | 文件数 | 用例数 | 结果与复核依据 |
| --- | ---: | ---: | --- |
| 0–39，除 23 | 39 | 526 | 508 项通过，含提交说明 3 项。插件渲染器配对和完整交付 2 项复验通过，[35](35-historical-fixtures.md) 补验 16 项实物。 |
| 23、40–60 | 22 | 279 | 组件及内置工作流两批分别通过 239 和 40 项。 |
| 61–76 | 16 | 420 | 409 项通过。按原请求与执行顺序修复后，定向 14 项通过，覆盖原 11 项失败。 |
| 77–110，除 93 | 33 | 393 | 其余 379 项通过。`export-browser` 中止前的 11 项及文件中止记录由完整复跑的 14 项替代。 |
| 111–118 | 8 | 118 | 页面复用、工程生命周期及对话相关用例通过。 |
| 119 | 1 | 20 | 工程对话独立进程全文件通过，含新增的返回保存与冲突用例。 |
| 120–123、125–168 | 48 | 717 | 初轮后段 709 项通过。第 1661、1823、1908 项分别复核在途订阅保护、换风格输入和重新设计确认反馈，均通过。换风格、重新设计及版本同步全文件复跑共 38 项通过。该组新增重新设计和菜单用例各 1 项、隔离 Edge 启动用例 3 项。 |
| 93、124 | 2 | 13 | 图版布置 2 项、浏览器 2 项、连续交互 4 项，工程打开 5 项。完整交互组 4 项均通过。 |
| 合计 | 169 | 2,486 | 包含 JS 用例及提交说明 3 项，按批次和对应修复复验汇总。 |

#### 条件与性能证据

初轮 30 项条件跳过分为历史实物 16 项、编辑历史 2 项、图版性能 8 项、工程打开 4 项。实物命令见[35](35-historical-fixtures.md)，编辑历史使用 `--expose-gc` 和 `LAYERSCENE_IMAGE_VERSION_PERF=history`，见[33](33-edit-and-task-state.md)。图版性能分别设置 `LAYERSCENE_IMAGE_VERSION_PERF` 为 `setup`、`browser`、`interaction`。工程打开设置 `LAYERSCENE_OPEN_PERF=1`，连同常规脚本缓存用例共 5 项。

4K 多层连续三次保存反馈为 28.9、12.9、17.5 ms，最大帧间隔 61.5 ms，第三次点击至最新缩略图可见为 201.1 ms。多界面工程两轮冷开与重开分别为 1,153 / 599 ms、511 / 481 ms。

80 分支场景切到 420 × 900 时，界面列表尚未收起，短暂遮挡「定位当前原图」。`81d0b72e` 等待界面列表收起后再用鼠标命中原入口。定向复验连续 3 次通过，`7a8e5bb8` 集成后完整交互组覆盖常规、4K、80 分支和多界面，4 项通过。

隔离 Edge 启动时曾因 `fetch failed` 遗留子进程。`fac3e218` 在读取调试页面或连接握手失败时关闭本次连接，等待本次进程退出。原端口暂时拒绝连接时在同一地址重试。新增 3 项用例均在 `two-workspaces-browser` 文件内。

### 最终集成与验收边界

最终集成版本为 `5e25542b`。后端对应 `353de0be`，前端对应 `3458234a`，此后仅变更测试及隔离浏览器辅助代码。相对 `65f143ac` 改动的 66 份 JS 与 MJS 文件均通过 `node --check`。

- **分批回归。** 169 个测试文件共 2,486 项，按初轮可沿用结果、修复后复验与条件补验去重，均有通过记录。初轮失败、取消及跳过情况见上表与初轮统计。
- **最终集成复验。** `npm run test:browser` 覆盖 7 个文件，51 项通过，失败、取消和跳过均为 0。再以 `LAYERSCENE_IMAGE_VERSION_PERF=interaction` 运行图版交互专项，4 项通过。两组均已纳入上述用例范围。
- **性能边界。** 多界面冷开时间仍有波动，4K 连续保存仍偶发超过 50 ms 的长帧。历史查询覆盖并发核验和异常保护，尚未对真实大体量历史索引进行压力测试。
- **制作与交付边界。** 九图真实调用与原批准见[18](18-nine-image-dispatch.md)。本轮隔离派发和产品服务复验新增生图 0 次。结算页两条原生图任务仍需修订，修订 124 的确认仅适用于指定三层。独立打开美术包和还原程序包的证据来自隔离样本，九图工程的正式交付仍须另行审核。
