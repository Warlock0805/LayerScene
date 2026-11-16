# 订阅分析与工程协作双轴审查

基线 `18aff94c`，审查版本 `aad5285c`。两轴独立核对 `git diff 18aff94c...aad5285c`。真实账户资格、仅订阅用量、宿主许可和图片质量按[验证单](live-verification.md)取证。

## Standards

| 优先级 | 审查发现 | 复核目标 |
| --- | --- | --- |
| P2 | 原组件领取因较早分析受阻时缺少持久等待依据，组件恢复也只唤醒分析队列。见 `src/editor/component-execution.js:54` 和 `src/editor/server.js:101,714`。 | 登记等待，分析结束或组件明确继续后沿原任务重新核对及通知。 |
| P2 | `src/editor/project-dialogue.js:375` 吞掉用量回执保存失败，后续任务仍可使用旧状态派发。 | 原限额事实先保护后续派发，保存失败后保留并补存同一次回执。 |
| P2 | `src/editor/subscription.js:242` 和 `src/editor/project-dialogue.js:360` 的授权判断分离。软性重复逻辑可导致同账号移除冻结模型后仍派发。 | 派发前复核实际冻结账号、模型及用量边界。 |
| P3 | `fdb6378b`、`73500b77`、`9d0c3b44`、`3fc295c6` 的原始正文包含 Git 默认 `# Conflicts:` 注释。 | 提交说明符合 `AGENTS.md` 的中文约定。任何历史说明调整前完整备份，核对树、父子关系、作者和时间。 |

共 4 项，最高 P2。

## Spec

| 优先级 | 审查发现 | 复核目标 |
| --- | --- | --- |
| P1 | `public/editor/project-dialogue.js:507` 的原提交标识只存在当前页，刷新或另一标签页重试可产生重复分析。 | 保全未确认提交身份，跨页面复用原标识，仅明确新要求创建新任务。对应规格故事 57。 |
| P1 | `src/editor/server.js:706` 和 `src/editor/task-continuation.js:51` 令已领取组件在暂停冷重开后无法核对并继续。 | 明确继续先核验原执行者、原任务、批准及账本，再恢复原安排。对应 10 的原任务恢复要求。 |
| P2 | `src/editor/dialogue-production.js:22` 拒绝整套方案来源，缺少实际目标选择。 | 选定规划页与实际界面，冻结方案版本、输入及适用批准。对应 08 的新增结果交接契约。 |
| P2 | `src/editor/workflow-task-control.js:130` 只把工程对话交接纳入跨通道等待顺序。 | 既有制作入口的有效同目标任务沿同一规则等待，保护原权限与原消耗。对应 09 的同目标及依赖顺序。 |
| P2 | `src/editor/subscription.js:192,224,255` 对同账号的限额阻塞缺少后续处理路径。 | 保留原用量及失败状态，仅通过平台证据或明确有界核对开放下一请求。对应规格故事 8。 |

共 5 项，最高 P1。

## 修复与复验

- 行为修复合入时为 `8203be0f`，代码对应 `ce261b77` 和 `7b4d0247`。8 项定向复验及末轮 3 项调度复验均通过。跨标签页复用未确认的分析标识，已领取组件先核对原执行者再继续。整套规划明确映射实际页后沿原制作合同交接。旧制作纳入同目标顺序，队列恢复会核对并通知原制作聊天。用量回执写入失败时仍保护后续派发，原返回补存会恢复同次用量事实。派发前复核冻结账号和模型。额度后的新尝试由用户明确确认并沿订阅门禁执行。[平台用量错误说明](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)
- 四处 Git 自动附加说明已更正。完整历史备份包含本次创建的 13 个分支，SHA-256 为 `A857BAF38854EE58C1BED245D1CBF9EE5753368FB600A57887234E8EBA95E5F7`。逐一核对 67 个提交的文件树、作者、提交者、时间及父子关系。仅四条正文移除默认冲突备注，并用本仓库提交钩子验证。受后继提交标识变化影响，原合入 `8203be0f` 对应 `e32e532c`。工作区差异一致，原历史可沿 `refs/backup/layerscene-subscription-workflow-8203be0f` 核对。见本机[完整备份](../worktrees/subscription-commit-message-backup-8203be0f/original-history.bundle)与[提交映射](../worktrees/subscription-commit-message-backup-8203be0f/rewrite.json)。
- `8203be0f` 扩大回归通过 165/170 项。两项布局反馈由 `86298344` 修复，正常新提交与原提交找回分别提示。修复合入 `9d5e845d` 后，四类分析整组通过 24 项。三项既有制作失败由 `392e6e3a` 修复，保留历史组件额度、独立局部修改的素材核对和副本领取。独立实际页按自身目标参与跨通道调度。修复合入 `ab82cf50`，定向回归通过 9 项。详见本机[扩大回归](../worktrees/subscription-final-regression-8203be0f-c77fc6e8b555403a9e0859f4a7fea5f6/results.tap)与[分析复验](../worktrees/subscription-feedback-regression-9d5e845d-fd4fcb74d6004bdba4a148b2fc3523a4/results.tap)。
- `ab82cf50` 的制作和恢复组合通过 114/115 项。唯一失败为视觉稿测试在原请求队列回执写盘前开始独立页保存，触发已有 409 竞争保护。独立整份视觉稿测试通过 39 项。`636ecdf2` 让该测试等待公开的原请求持久状态，完整视觉稿测试 39/39，原用例连续 8/8。实际浏览器另发现任务中心当前页只有订阅分析时仍提示无任务，`a01d5b51` 修正后 3 项页面回归通过。合并 `0fffaeeb` 的最终编辑器已冷重开验证正确计数、原请求状态与返回画布。
- 最终运行源码 `0fffaeeb` 的六个制作、调度与恢复文件通过 115 项，失败、取消与跳过均为 0。运行前后提交一致。详见本机[文件清单](../worktrees/subscription-delivery-regression-0fffaeeb-3f663223d7d6412ebb826dd0fc9f3279/start.json)及[最终测试日志](../worktrees/subscription-delivery-regression-0fffaeeb-3f663223d7d6412ebb826dd0fc9f3279/results.tap)，日志 SHA-256 为 `2F5F30625DDB7E0706DF51E8E12264E4272CA6D4185E7E09EE1F7C12C4A8CEE1`。
- 集成提交 `29b3ab99` 联合回归覆盖 25 个文件，通过 409 项，失败、取消与跳过均为 0。覆盖正式风格定稿与订阅整套规划、身份连续性、制作与分析调度、保存和恢复。测试沿本机临时端口和外部服务替身执行。详见本机[文件清单](../worktrees/subscription-final-joint-29b3ab99-8372ee3a85e34b37897b86fbeeededfb/start.json)及[联合回归日志](../worktrees/subscription-final-joint-29b3ab99-8372ee3a85e34b37897b86fbeeededfb/results.tap)，日志 SHA-256 为 `D7BFB44369141142062C52273DB8DB5DA405CCA6E90D12533C42931D00DE42F7`。

## 2026-11-16 集成增量复审

以 `29b3ab99...60c46872` 为检查范围。规范轴发现四项，涉及未知导航阻塞数据位置、丢失浏览器回执后无法查询、原生链接接收提示和代理兼容进程停止。规格轴发现四项，涉及原导航回执查询、原生链接接收提示、分析服务返回通用限流，以及授权错误页无法解析时的诊断。两个轴共同指出的导航回执问题合并验收。

- `60c46872` 的 10 个跨功能测试文件通过 104 项，失败、取消和跳过均为 0。运行前后提交一致，待测源码无本地修改。[测试清单](../worktrees/subscription-joint-60c46872-1794797380/start.json) · [测试日志](../worktrees/subscription-joint-60c46872-1794797380/results.tap)，日志 SHA-256 `B76D20FD5B929E56C5C06F293AD55597489295CC42F75309F9CB5F36704FC1D1`。
- `28aee68d` 合入授权错误状态与脱敏编号保留、通用 HTTP 429 和明确流式限流后的账号派发保护，以及兼容代理子进程信号转发。Windows 测试使用受控的停止信号，当前固定编辑器使用 Node 的原生代理配置。[OpenAI Responses 错误码](https://developers.openai.com/api/reference/resources/responses/methods/create)
- `40ccf1ea` 合入旧聊天原回执只读查询和未知导航记录的迁移修复。导航操作进行时继续保护目录切换，原始未知回执在迁移后保留。旧入口提示按系统回执显示，桌面实际目标待用户核对。S11 分支相关测试通过 56 项，失败 0。
- 合并后 `40ccf1ea` 定向复验 13 项全部通过，覆盖导航回执和迁移、限流、代理、授权错误诊断及切页继续。固定编辑器升级前后 16 个工程的保存摘要一致。真实模型与桌面切换继续按各自验收单取证。

- `dde2140a...d0185ab5` 的 S02 响应格式修复通过独立规范和规格复审。合并媒体类型可能误记完成、异常正文保留提示不准确两项已修复。最终 3 项定向回归通过，覆盖 12 类脱敏诊断及冷重开、合法事件流参数、伪装媒体类型和未读流释放。
