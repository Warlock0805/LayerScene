# 26: 大工程打开与空闲性能

**What to build:** 大工程使用者打开工程后能尽快操作当前界面。空闲时减少重复读取和请求，任务、采用与交付变化仍及时呈现。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 34、51

- [x] 同机同工程记录优化前后的冷启动与缓存命中结果，覆盖多界面、多素材和多回执样本。从打开到当前图版可选择、平移并展开详情计时，另记空闲期请求量与读取耗时。
- [x] 在日常打开和指定目标直达两种路径中，核对按需载入的低频工具首次使用、失败重试与再次打开。当前界面、历史链接和返回位置均正确。
- [x] 对照空闲和存在活动任务两种情况。另一个窗口改变采用版、任务状态或交付回执后，当前窗口能及时显示有效变化，保留用户正在编辑的输入。
- [x] 新建、恢复、切换界面或修改绑定后重新读取正确的身份与回执。不同工程和聊天的资料互不串用，断开后恢复可重新核对。
- [x] 在相同测量时段和可比样本下重复对照，记录环境、样本、首屏耗时、空闲请求量及活动刷新延迟。以可复现的目标指标改善及功能回归结果验收。

## Comments

### 2026-12-12 工程打开及状态刷新验收

Windows，i5-12400F，隔离 Edge 159.0.4402.55，1440 × 920。使用同一夹具重建临时工程，含 24 个界面、24 份独立 PNG、10 个分支、48 份合成交付回执。每轮在同一工程中清空浏览器缓存后打开，再重开一次。首屏从导航到平移生效、选中当前图版并显示详情操作。稳定 850 ms 后统计 5 秒内发起的 API 请求与累计读取耗时，单位为毫秒。

| 指标 | 对照 `0b015d33` | 优化后 `438b42a3` |
| --- | --- | --- |
| 首屏，两轮冷开 | 714、407 | 795、375 |
| 首屏，两轮重开 | 389、402 | 316、420 |
| 两次重开脚本命中 | 0/71、0/71 | 68/68、68/68 |
| 5 秒请求数，按冷、重开、冷、重开排列 | 8、7、8、8 | 3、2、2、2 |
| 同序累计 API 读取耗时 | 423、190、260、246 | 12、9、7、8 |

同机有并行验收，冷开耗时波动较大。可重复的改善是空闲请求量、读取耗时及重开脚本复用。浏览器只复用经内容摘要重新核对的静态脚本和样式。工程信息、聊天资料和令牌继续按请求读取。已登记的交付按编号追加，空闲检查只读目录索引，打开回执仍核对包体。

- 同一测试在对照版本中等待另一窗口新登记的任务经过 200 次轮询，节点详情未出现原任务。优化后另一窗口登记、开始和受控失败至详情更新分别为 941、1495、1495 ms，采用更新为 2430 ms。中断查询后写入临时回执，重连 1094 ms 后可见交付入口。逐步核对改图要求保持、回执编号正确、切换界面后不显示前页回执。
- 工程任务首次打开组件批次及原批次链接直达均覆盖脚本中断、重试、关闭、重开和返回定位。工程列表请求中断时仍可直达。历史成果、组件批次、不同聊天位置、工作聊天换绑与跨工程晚到响应、两版正式交付及恢复副本另经独立场景核对。
- `conversation-availability.test.js` 19 项通过。打开「项目与聊天」的绑定读取从两次降为一次，显式检查与重新打开重新读取。合并后定向回归 12 项通过，首次状态检查的跨页采用、任务进度、组件观察 3 项通过。隔离 Edge 与 HTTP 专项 5 项通过。

复验命令在仓库根目录执行。对照使用相同的 `project-open-performance.test.js` 配合对应版本的 `public`、`src`、`test-support` 和 `package.json`。

```powershell
$env:LAYERSCENE_OPEN_PERF='1'
node --test --test-concurrency=1 test/editor/project-open-performance.test.js
node --test --test-concurrency=1 test/editor/conversation-availability.test.js
node --test --test-concurrency=1 --test-name-pattern="原页可继续画布|已入画布|画布显示真观察框" test/editor/codex-plugin.test.js test/editor/page-sorting.test.js test/editor/canvas-component-observations.test.js
node --test --test-concurrency=1 --test-name-pattern="普通保存及另存|两份画布|独立网页复制|工程画布首页|从已接回|画布批次总览逐页|聊天打开指定历史目录|项目与聊天每次|初次连接读取期间|跨工程后原核验|同工程跨页面后|工程快照包含更换" test/editor/image-version-adoption.test.js test/editor/codex-canvas-open.test.js test/editor/canvas-batch-component-production.test.js test/editor/canvas-skill-results.test.js test/editor/conversation-availability.test.js
```
