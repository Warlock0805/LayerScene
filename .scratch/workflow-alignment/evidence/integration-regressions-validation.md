# 工作流自动化回归验证

## 范围与环境

2026-11-03，从集成版本 `83dfc44678688c803ad7ea34b90998b421a88fd2` 建立独立回归分支，沿用已确认的公开编辑器、工程服务、工程状态与交付文件边界。外部消息及图片返回使用受控夹具，本记录不作为真实图片质量或实际执行并发证据。

自动化使用独立临时工程和动态测试端口。测试修订覆盖整体外观、同风格规划、组件调度、宿主管理、接续恢复及批量创作。

## 失败定位与修订

| 失败 | 原因与采用的修订 | 保持的行为要求 |
| --- | --- | --- |
| `scene-visuals.test.js` 两项将全部 1500ms 定时器数量断言为 1 | 编辑器已有全局进度轮询；通过实际工程 HTTP 读取验证面板续读及关闭停止，避免把其他模块的定时器归入面板。 | 单轮读取一次；切页、关闭、重开及切工程后迟到结果不会覆盖当前输入，也不重复续读；候选采用和恢复保持布局。 |
| `style-pages.test.js` 释放外部队列后仍显示正在提交 | 页面虚拟时间与外部回执持久化使用不同的异步时序；先通过认证的公开工程读取确认原请求已经排队，再推进页面时间。 | 同一原请求从提交、排队、实际规划、未知至迟到完成；仅投递一次；主反馈为中文。 |
| `component-scheduling.test.js` 两项在固定两秒后尚未收到接续信封 | 容量释放后仍须核对原依赖、工作流、批准及恢复状态；改为等待外部 transport 实际收到指定原请求的接续事件，保留 30 秒故障上限。其余相同夹具使用同一同步方式。 | 同系列串行、跨工程容量、未知占位、停止及损坏任务隔离、原聊天归属与批准预算保持；直接领取才授予图片许可。 |
| `host-routing.test.js` 已完成管理操作的投递状态为 unknown | 夹具将真实 Node 子进程、两次认证 HTTP 和落盘限制为 500ms；采用队列 transport 既有 15 秒正常期限，以公开操作状态确认管理完成及排队回执。 | 管理完成早于 queue 回执；原消息路径与摘要可核对；公开结果隐藏凭据。 |
| `bridge-resume.test.js` 重启后读取及 `batch-visual-creation.test.js` 冷开读取报 `bad port` | 系统动态分配到 Fetch 禁用端口；启动和重启复用已有 `startTestServer`，关闭被禁用的临时服务后重新申请端口。 | Fetch 的端口保护保持；未知启动错误仍失败；既有端口辅助测试验证重选上限与错误传播。 |
| `batch-visual-creation.test.js` 点击批次入口时出现 `null.focus` | `openEditorPage` 的短暂 idle 不保证目标工程已经打开；测试先观察工程标题实际成为目标工程，再进入批次。 | 受控返回保持候选，明确选择后各图分析来源独立；原图、备份和恢复保持。 |

## 验证结果

| 验证 | 结果 | 日志 |
| --- | --- | --- |
| 集成原完整运行 | 526 项，520 通过、6 失败。 | `E:/LayerScene/.scratch/worktrees/workflow-integration-suite.log` |
| 首次独立运行整体外观与同风格规划文件 | 27 项，25 通过、2 失败；整体外观两处计时器归属断言稳定复现，同风格规划在独立环境通过。 | 当前回归执行记录。 |
| 四个原失败文件并发验证 | `node --test --test-concurrency=4 --test-timeout=120000 test/editor/scene-visuals.test.js test/editor/style-pages.test.js test/editor/component-scheduling.test.js test/editor/host-routing.test.js`：60/60 通过，65.03 秒。 | `E:/LayerScene/.scratch/worktrees/workflow-regressions-focused.log` |
| 默认完整运行 `npm test` | 529 项，526 通过、3 失败，670.98 秒；原六项失败全部通过。新增两项明确为 `bad port`，一项为批量入口初始化竞态。本轮不是全套全绿结论。 | `E:/LayerScene/.scratch/worktrees/workflow-regressions-full.log` |
| 新增间歇失败的独立复现文件 | `bridge-resume` 与 `batch-visual-creation` 两文件独立 19/19 通过，结合完整运行堆栈定位上述环境及初始化问题。 | 当前回归执行记录。 |
| 三项追加修订及最新集成补验 | `bridge-resume`、`batch-visual-creation`、`test-server`、`batch-visual-overview`、`page-export-review` 五文件共 31/31 通过，2.83 秒。 | `E:/LayerScene/.scratch/worktrees/workflow-regressions-followup.log` |
| 初始化竞态受控对照 | 对初始 `/api/projects?includeDeleted=1` 的 HTTP 返回施加 1 秒延迟：移除工程就绪屏障时重现 `null.focus`；保留屏障时同一批量选用、备份与恢复案例通过。 | `E:/LayerScene/.scratch/worktrees/workflow-regressions-ready-red.log`、`E:/LayerScene/.scratch/worktrees/workflow-regressions-ready-green.log` |

默认完整运行开始后同步了集成新增内容，最终统计以原始日志的 529 项为准；新增批量总览及导出行为另有上述明确的追补检查。60 项和 31 项检查分别证明其覆盖范围，不替代所有最终实现合入后的统一完整验证。项目 `npm test` 脚本保持既有配置。

## 回归分支集成验证

2026-11-03，在 `E:/LayerScene/.scratch/worktrees/workflow-integration` 的 `codex/workflow-alignment` 分支，将回归提交 `89e19a9b73e65c3c8833abe3f8d717898ca81f8e` 合入集成基线 `b9e7ad0126d9d137ee02268fa81fc05f134b1875`。合入差异为六个测试文件及本验证记录，无冲突；集成基线已有的批量创作分步操作和总览测试保持。

`node --test --test-timeout=120000 test/test-server.test.js test/editor/batch-visual-overview.test.js test/bridge-resume.test.js test/editor/batch-visual-creation.test.js`：23 项通过，0 失败，1.98 秒。覆盖 Fetch 禁用端口重选与错误传播、接续凭据和重启恢复、批量输入冻结与独立额度、候选明确选用和备份恢复、工程就绪屏障，以及分步总览和返回画布。日志：`E:/LayerScene/.scratch/worktrees/workflow-regressions-integration.log`。

六个回归测试文件均通过 `node --check`。按既有 CRLF 行尾检查合入差异，`git -c core.whitespace=cr-at-eol diff --cached --check` 通过。

本次小范围集成检查与上表 60 项、31 项及初始化竞态红绿对照共同提供各自范围的证据；最终合入状态未重新运行完整测试集，不能据此声明全套全绿。任务 13、17 的既有关闭记录与任务 22 的待验收状态保持。测试使用独立临时工程、动态端口及受控外部执行和图片返回，实际图片调用 0 次。
