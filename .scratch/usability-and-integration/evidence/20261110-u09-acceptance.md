# U09 多图调度与局部恢复验收

核对日期：2026-11-10。任务：[09 多图调度与局部中断恢复](../issues/09-multi-page-scheduling-recovery.md)。本次复核基线 `62c9aa2b`，交付前已同步集成 `9d17ce33b399c5c63316da8fe66346ca405e77ab`；公开服务与编辑器测试边界沿[已确认方案](../../spec-ticket-revision/review-plan.md#测试与切片约定)。

## 最小跨图样本

复用工程主聊天专项工程 `dc7daf79-1057-486a-8633-ed49b722933c`、原批次 `232b0755-3ad2-484f-b7ec-8031fef4cd63`。原完整确认包含 teal、同系列 teal2 及独立 amber，共三图四件。teal/C01 原一次预算用尽，teal/C02 合格；teal2 仅依赖并复用 C02，因此前图确定结束后可推进；独立 amber 不受 C01 缺件或 teal2 方向替换阻断。原批次最终工作流结束、合格 3/4、缺件 C01，实际调用 4/7；amber 合格即停，未用三次不移用。

本次未修改该真实工程、原素材、历史批准或原账本；没有新增真实聊天、消息或图片调用。历史真实记录依其原样本与版本适用，本次测试覆盖当前软件的对应边界。

## 逐项结果

| 条件 | 已证内容与证据 | 边界 |
| --- | --- | --- |
| 冻结归属、独立推进及顺序 | [原批次登记](../../unified-project-coordination/evidence/08-real-batch-registration.json)、[原批次最终核对](../../unified-project-coordination/evidence/08-original-batch-final.json)保留原完整确认、逐图身份和顺序。当前 `component-scheduling` 五项及 `batch-component-production` 的系列、逐件阶段预算、局部失败/未知与冷重开场景通过。 | 受控图片返回只证明协议与调度，不证明图片质量。 |
| 排队、执行、完成及未知区分 | 当前公开容量入口经 `host-image-capacity.js` 共用宿主占用，`planning-scheduling` 九项通过，包含实际容量受限、开始与许可分开、未知保留占位、未领取未知不占实际位置、设计与制作共享容量。 | 静态上限 2 是软件门禁；不得加总历史两个池的数字或把预留许可当成宿主真实执行。 |
| 状态入口、原因、恢复及继续编辑 | 当前 `component-production-workflow` 的“多界面组件状态在画布持续更新，未知与失败独立可达，重开及迟到交付保留人工文字和原额度”通过；`task-recovery` 覆盖关联入口、原原因、原任务定位及返回画布。真实任务中心、历史展开与返回见[05 原恢复验收](../../unified-project-coordination/issues/05-history-recovery.md#2026-11-07-真实宿主重开与原执行者完成验收)。 | 本次编辑器验证使用实际产品模块及受控 DOM；真实浏览器证据来自原专项。 |
| 重开、重复操作、迟到及未知核对 | [真实宿主重开保全](../../unified-project-coordination/evidence/05-real-host-reopen-preservation.json)和[amber 图级收尾](../../unified-project-coordination/evidence/amber-runtime/16-image-closeout.json)证明原 owner/run/attempt、原 PNG、原批准和余额保持，恢复新增图片 0。当前 `generation-recovery-http` 十四项及 `task-recovery-native` 两项通过；原未知请求不能补领新图片许可。 | 原观察器 `offlineObserved:false`，不冒称采集完整离线窗口；同 owner 恢复沿原许可，未创建替代执行者。 |
| 跨图成功、局部失败与中断完整链 | [原批次最终核对](../../unified-project-coordination/evidence/08-original-batch-final.json)包含局部缺件、独立成功、重开恢复及真实浏览器回执。[方向替换重开核对](../../unified-project-coordination/evidence/09-status-fixed-reopen-verification.json)保存原版本、人工画布与独立 amber；新方向未授预算。当前批次失败隔离、未知迟到及多界面人工文字保护均通过。 | 单件合格、局部交付、工作流结束与整屏定稿分别表达；不重判原失败或旧方向。 |
| 工作流重叠与原生图片工具同时调用 | 两个图级工作区间重叠，见下节。两个原生图片工具时间均已有原始证据，且没有重叠。 | 原生图片工具同时调用仍未验，本票保持开放，不填写 `Resolution`。 |

## 真实时间与容量

原批次 teal2 图片级工作区间为 `2026-11-07T06:52:26.780Z–07:00:49.205Z`，amber 为 `06:52:17.426Z–09:09:37.363Z`，两者实际重叠；原批次最多两个图片级工作流。第三项拒绝、设计与制作共享容量、同组件/系列顺序和未知占位由当前公开受控调度测试补核，不将请求数量或代理名称作为运行证据。

[amber 原生工具记录](../../unified-project-coordination/evidence/amber-runtime/native-tool-timing.json)为 `06:56:17.439Z–06:56:45.951Z`；[teal2 原生工具记录](../../unified-project-coordination/evidence/teal2-runtime/native-tool-timing.json)为 `06:56:50.061Z–06:57:06.199Z`。间隔 `4110ms`，因此已有记录证明图级工作流重叠，不能证明原生图片工具同时运行。

## 本次零图片验证

测试使用独立临时工程、随机本机端口 `listen(0)` 及既有外部宿主/图片边界夹具；没有启动 4325 产品服务或独立 Codex 环境。先在受限沙箱执行时，本机请求遭 `EACCES`，未进入业务验证；平台批准相同 Node 回归后正常执行。

```text
node --test --test-force-exit test/editor/component-scheduling.test.js test/editor/planning-scheduling.test.js test/editor/task-recovery.test.js test/editor/task-recovery-native.test.js test/editor/generation-recovery-http.test.js test/editor/component-production-workflow.test.js test/editor/batch-component-production.test.js
```

结果：116 项，115 通过、1 失败。唯一失败为 `component-production-workflow.test.js` 的“原批次两个成员由同一协调者持续提交并装配独立文字，重开重复操作不建立新版本或批准”，在初始受控分析任务未于夹具等待窗口到达时失败，未进入该场景业务断言。相同版本单独执行以下命令后 1/1 通过（约 2.9 秒）：

```text
node --test --test-force-exit --test-name-pattern="原批次两个成员由同一协调者持续提交并装配独立文字" test/editor/component-production-workflow.test.js
```

保留整组首次失败与定向通过两项事实；不将其写成整组 116/116。当前未复现业务缺陷，未新增测试、修改软件或重构。生成的临时工程在核对本工作树边界后移除。

同步集成后，客户端程序、当前身份与手动绑定边界有更新，调度及恢复实现未改变。按交叠影响复验跨图调度、规划容量、原请求只读核对、原 owner 恢复及画布人工编辑保护：

```text
node --test --test-force-exit --test-name-pattern="同工程跨界面|同一规划聊天的独立界面|恢复核对HTTP|宿主重开丢失|恢复证据只采信|多界面组件状态在画布" test/editor/component-scheduling.test.js test/editor/planning-scheduling.test.js test/editor/generation-recovery-http.test.js test/editor/task-recovery-native.test.js test/editor/component-production-workflow.test.js
```

结果 6/6 通过（约 36.5 秒）。证据文件的 11 个本地链接及 `git diff --check` 通过。

## 待补条件

原生图片工具同时调用没有适用的真实证据。现有样本预算与历史任务均已确定结束，不能为补造并发重新派发或移动未用额度。本次不请求、也不执行图片调用；如未来确需验证，须另有实际创作需求、至少两项合法独立原调用的明确样本、逐件/总体上限、停止条件及平台许可，再记录两次原生工具的真实起止。仅为本票制造重叠不是追加调用的理由。

本次没有新增当前 4325 浏览器操作证据；上述入口与返回分别以当前产品模块测试和原专项真实浏览器证据核对。后续产品集成若改变相关界面，应补对应浏览器复核。

## 2026-11-11 固定地址任务中心复核

运行源码 `ee4acd28`，编辑器 `http://127.0.0.1:4325/`，验收副本 `4097515c-3aca-4862-b3d5-45cd7a7c2ddf` 修订174。浏览器从代表页进入“任务中心”，展开“其他界面的原请求详情”，分别看到 U05 `0b24c2e0-0a0b-45e9-9191-bdffe7a19b0b`、U14 `18040ba4-82bc-453a-89b6-c199d9cfb699`、U15 `8bba569a-5594-490b-9134-4fb7da9a642e` 的独立入口。三页均显示“结果待核实”。

点开 U05 的“查看原任务与结果”后，实际定位到 640×480 原截图任务，显示原超时原因、尚未领取实际调用及仅供查看状态。点击“返回画布”回到正常工作区并显示“已保存”。仅执行浏览器查看与导航，未操作恢复执行或发起新请求。验收副本和原奖励工程的持久文件 SHA-256 均与[当前产品回执](../../open-tasks-20261110/integrated-history-recovery-product-receipt.json)一致。原生图片工具同时调用仍待实际验收。
