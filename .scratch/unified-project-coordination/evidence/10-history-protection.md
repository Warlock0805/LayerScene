# 历史工程接续与执行权保护验收

日期：2026-11-07。任务：[10](../issues/10-historical-project-continuation.md)。产品地址：`http://127.0.0.1:4325/`。

## 实现与保护边界

- 原停止保护 `8d1c5f6`、`01702a10` 分别复用于 `ebd3738`、`b143264`；新增保护提交 `8cd928d`，图级 owner 中断窗口保护提交 `66476a3`，认证保存保护为 `f31b1eb`。已同步集成 `1ede3c0` 和 `1b1bc29`；后者合并点为 `e15e8e7`，同时保留接续续期和停止路由。
- `advanceAssemblyBatch` 和服务准备入口在启用或准备聊天前核对停止、历史副本与当前批次归属，拒绝时保留暂停状态及原工程文件。
- 原已领取执行者沿原 token、协调聊天、owner、工作流版本、批准及原预算继续冻结请求；主聊天接续后的新聊天不能冒领。原认证迟到交付保存到原版本，当前画布受到保护。
- 停止须有工程及私有请求双持久证据，证明未领取、未初始化且无调用许可；图级 owner 已领取或已释放的历史也会拒绝停止。未知执行、原账本目录、缺记录、已领取但尚未保存外层回执等状态均保留原记录。
- 永久停止追加不可由画布历史撤销的记录；保存重开、撤销与重做均保持。旧批准下已提交和未提交成员全部拒绝消费；重新审阅使用新批准。
- 独立副本保留素材、文字、布局、历史来源和原账本，原请求执行权保持隔离。副本正常编辑、撤销、保存重开及页面导出准备可用。

## 软件验证

测试使用公开请求、工程应用服务和完整编辑器脚本边界；独立服务器均使用临时端口且不打开浏览器。实际图片工具调用为 0。

- 历史接续、停止、原锁、备份、任务中心、连续创作及装配组合：128/128。该轮完成后新增的同 owner 接续续跑公开 HTTP 切片为 2/2，新批准不重复消费切片为 1/1，图级 owner 中断窗口为 2/2。
- 原内置工作流版本冻结、缺指纹、版本资源移动、缺失或不兼容依赖时保留 PNG 与审核：5/5，来自 `component-generation.test.js` 的对应公开行为用例。
- 原认证保存持续受阻后的恢复与冷重开，以及 Windows `EPERM`、`EACCES`、`EBUSY` 短暂占用：2/2。原 callback/token 重开仍可幂等回写，仅一个候选，不重复派发。
- 消息桥恢复与旧路由认证兼容：15/15，见 [日志](10-request-compatibility-tests.txt)。
- 同步 `1ede3c0` 后，停止、原执行权、装配、页级收尾与认证保存最终组合：80/80，见 [日志](10-postmerge-tests.txt)。
- 同步实际最新 `fa7f20b` 后，停止及认证保护 34/34、原 owner 接续及迟到回流 2/2，见[交叠回归](10-latest-integration-tests.txt)。`98bb876` 同时兼容 `component-execution-v1` 与 `component-image-coordination-v1`，新图级协议额外核对原 owner、协调者、executor 和 `runId`；公开撤销后原持锁身份保全的新增断言已先失败后通过，随后同 owner 可继续原冻结初始化与唯一许可。

关键新增行为均先观察失败再实施：停止批次再次继续、停止界面入口、任务中心停止投影、合法迟到交付、原已领取 owner 接续、图级 owner 中断窗口及认证持久故障恢复。

## Windows 保存故障

组合验收捕获到原分析 callback 的临时 `EPERM`，位置为 `routed-request-store.js` 原子替换 `.routed-requests/planning` 快照；具体异常见 [诊断](10-callback-diagnostic.txt)。采用与工程保存一致的有界等待策略，只重试同一临时快照的原子替换，保留原认证文件，不重新派发业务。公开故障注入同时确认：成功补存后须从持久快照去掉旧 `persistenceError`，否则冷重开会错误地继续拒绝原幂等 callback。

## 隔离夹具与正式产品验证

历史种子由[夹具脚本](../execution/10-create-history-fixtures.mjs)创建，身份见[回执](10-browser-fixtures/receipt.json)，工程及私有请求的双份原执行记录见[核对快照](10-browser-dual-records.json)。夹具中的旧职责聊天是受控历史资料；旧 owner 接续、认证回写与迟到交付的边界由上述公开 HTTP、工程服务及完整编辑器模块测试验证。

正式服务对未开始批次停止返回 200，同一操作重试返回 200，重开后只保留一条停止记录；未知执行夹具返回 409 并保留原状态，见[API结果](10-real-service-stop.json)。真实浏览器随后打开停止工程并显示“已停止”，见[页面截图](10-browser-stopped-page.jpg)。停止动作的成功证据来自正式 API；浏览器停止入口的点击与成功反馈另有完整编辑器脚本测试覆盖。

独立副本 `d24954e0-d6ea-4f87-87bb-71208b0786ec` 经正式 API 导入，恢复旧请求、启用旧批次均返回 409，批次仍暂停，见[副本执行边界](10-real-service-copy.json)。真实浏览器完成文字修改、撤销、恢复、保存、导出、返回及刷新重开；[核对记录](10-browser-copy-verified.json)确认导出备份 7 个文件摘要有效、原 PNG 摘要保持，[导出页面](10-browser-copy-export.jpg)与[重开画布](10-browser-copy-reopen.jpg)记录该轮实际界面。

真实浏览器对未知执行夹具进行一次核对，反馈原范围仍暂停、结果未知且须核对原调用，并可返回原画布，见[核对反馈](10-browser-unknown-continue.jpg)。保留未知不重新派发，与正式 API 拒绝停止及隔离测试中的拒绝再启用相互印证。

副本明确接入新的真实主聊天 `01a1b499-4d2e-71f1-8ee0-ebf0307e54a4`，[绑定记录](02-first-selection-final-binding.json)同时保存原工程两职责来源。新主聊天处理新零图片请求 `3c719a73-a4b0-4086-a9fd-080c7b4d65d6`，后台完成后由浏览器比较采用、保存并刷新重开到 revision 22；[后台执行记录](05-background-native-turns.json)、[采用核对](05-background-adopt-verified.json)及[重开画布](05-browser-background-adopt-reopen.jpg)确认新请求未进入历史执行权集合，旧 PNG、样式和几何保持，图片调用为 0。

原“奖励确认弹窗”工程保持独立待续：[基线](reward-protection-baseline.json)、[停止后核对](reward-protection-continued.json)及[新主聊天接入后核对](reward-protection-after-routing.json)的工程 SHA-256 均为 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c`，revision 63、批次暂停与旧未知请求保持。本任务未对该工程执行退休、恢复、接续或图片调用。

## 页面进度停止投影

同步 `fe804ec` 后，公开编辑器回归确认页面按钮在收到 `executionStops` 后仍沿保留的原 `queued` 请求显示排队。`pageProgress` 现按停止记录投影为“已停止”，保留原请求与账本状态；已停止请求不占活动状态，同页后续新批准任务仍正常显示排队。即时反馈、重开显示及新请求排队由[停止回归](10-page-stop-projection-tests.txt)覆盖，32/32；多界面运行、未知、迟到交付与人工编辑投影复验 1/1。上述均为独立临时端口的完整编辑器脚本验收，没有访问或改变产品服务及真实执行工程。

## 独立副本历史状态投影

`cc0c87b` 将 `portableRecovery.requestIds` 中的原请求从副本当前活动队列显示中隔离；仅有历史请求的页面显示“历史记录”。任务中心明确标注“历史记录 · 原工程”与原工程执行、排队依据，保留原状态、批准和账本。副本明确提交的新请求仍按实际状态显示排队。

页面与任务中心两项显示均经公开编辑器先失败后通过；停止与任务中心回归 52/52，历史视觉/分析归属及副本新请求回归 2/2。同步最新集成后的副本历史队列与独立新请求页面复验 2/2，见[日志](10-portable-progress-tests.txt)。已同步 `5857f48`、`3adb99e` 及 `2ce64d4`；前端语法检查通过。此切片不访问产品服务、`.runtime` 或真实执行工程，不改变原执行记录和预算。

## 历史组件制作记录与范围审阅

`ffe2f14` 在组件制作记录与清单审阅中标明“历史记录 · 原工程”，将旧余额明确为原工程账本记录，保留原批准、状态与余额。原范围显示“历史范围只读”，禁用继续操作并提示副本不继承执行权；尚未派发的旧批准也明确只读。历史候选保留查看入口，原候选执行操作不在副本开放。

公开编辑器先复现制作记录、成员排队和可继续提示，再逐项修复。独立副本可通过实际界面修订普通文字及图片排除范围、确认边界、保存新清单，另行批准本次两件各一次的新范围后正常排队。新提交前零派发；新请求只送受控传输边界，原任务对象与原批准逐字段保留，原工程保持。停止、连续制作与清单回归 58/58；同步 `a519c45` 后历史范围及副本新请求复验 2/2，前端语法检查通过，见[测试日志](10-history-component-ui-tests.txt)。验收使用独立临时服务与编辑器脚本，不操作正式服务、浏览器、`.runtime` 或真实图片工程。

`16e0c04` 上的[真实浏览器DOM观察](10-browser-history-readonly-dom.json)记录原范围按钮可见、文本为“历史范围只读 · 2件图片”、`isEnabled:false`；同次[可访问性快照](10-browser-history-readonly.ax.txt)记录原工程历史批准及余额、制作记录归属、副本不继承执行权和禁用的 `continuous-create`。主代理观察后返回原画布。[面板截图](10-browser-history-readonly-final.jpg)仅作为界面上下文，按钮禁用结论以DOM及可访问性记录为依据。

## 正式验收项证据对照

| 任务10验收项 | 对应证据与证明范围 |
| --- | --- |
| 历史双职责、清单契约、版本、批准、回执及账本可追溯，旧件不重新初始化 | [原工程双持久记录](10-browser-dual-records.json)、[接入记录中的旧双职责来源](02-first-selection-final-binding.json)、[身份冻结及备份保全回归](10-postmerge-tests.txt)；真实副本保留旧来源，隔离测试核对原结构及冻结身份。 |
| 更换主聊天只影响新请求，原认证、预算及迟到归属保持 | [原owner接续与迟到回流2/2](10-latest-integration-tests.txt)、[原认证重开与终态迟到返回15/15](10-request-compatibility-tests.txt)；[真实新主聊天新请求](05-background-adopt-verified.json)未进入历史执行权集合。旧owner更换及迟到回流为隔离公开HTTP验证。 |
| 核验旧owner和合法恢复，阻止在途双写 | [图级owner及迟到领取保护](10-latest-integration-tests.txt)与[原已领取执行者续跑、错误接管拒绝](10-postmerge-tests.txt)；[原锁到期保持只读的公开恢复用例](../../../test/editor/component-generation.test.js)核对恢复条件。测试均保留原执行记录及调用额度。 |
| 跨工程及副本执行权隔离，历史素材仍可编辑导出 | [正式服务拒绝副本恢复及继续409](10-real-service-copy.json)、[浏览器编辑撤销恢复保存导出及7文件校验](10-browser-copy-verified.json)、[新零图候选采用重开](05-background-adopt-verified.json)、[历史范围按钮可见且禁用](10-browser-history-readonly-dom.json)；[副本UI回归](10-history-component-ui-tests.txt)确认新批准与原记录分开。 |
| 沿冻结版本和指纹继续，缺失或不兼容只限制相关执行 | 上述软件验证记录5/5；[工作流公开行为用例](../../../test/editor/component-generation.test.js)覆盖升级沿原版本、缺指纹、原版本资源移动/不可用、运行库清单缺失或不兼容，并核对原PNG、审核、预算与编辑入口保留。该项为隔离软件验证。 |
| 双持久证据充分才停止，未知或证据不足保留并反馈 | [正式服务双份核对](10-browser-dual-records.json)、[停止200及未知拒绝409](10-real-service-stop.json)、[浏览器未知核对反馈](10-browser-unknown-continue.jpg)；[并发及证据不足回归](10-latest-integration-tests.txt)覆盖owner中断窗口、账本目录和原许可。 |
| 停止跨保存重开及撤销恢复持久，拒绝不启用、不增预算、不留重复许可 | [正式服务幂等重试及重开唯一停止记录](10-real-service-stop.json)、[浏览器已停止状态](10-browser-stopped-page.jpg)、[停止后撤销恢复与新批准测试](10-latest-integration-tests.txt)及[页面即时/重开投影](10-page-stop-projection-tests.txt)。 |
| 隔离历史及独立副本组合、真实浏览器入口操作反馈返回、原奖励保持待续 | 真实浏览器编辑/导出/重开、未知核对、主聊天新零图请求与采用均见本文件“隔离夹具与正式产品验证”；原奖励[基线](reward-protection-baseline.json)与[接入后摘要](reward-protection-after-routing.json)一致。旧owner、迟到返回、错误接管及停止竞争由隔离公开行为测试完成。 |

以上八项均已满足任务10的正式验收范围。结论结合正式应用API、真实浏览器及隔离公开行为验证；新主聊天的真实闭环为零图片请求，原奖励工程继续独立待续。
