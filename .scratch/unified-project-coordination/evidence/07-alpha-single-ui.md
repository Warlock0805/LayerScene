# 单次透明续作界面验证

日期：2026-11-09。基线：`3aa420cd8670bba15e60898b649869e49e2e65aa`。分支：`codex/upc-alpha-single-ui`。

## 实现范围

`public/editor/component-generation.js` 为已结束的 `alpha-intermediate` 记录提供单次透明续作入口。审阅展示原组件和唯一已审实心图归属、原 attempt 与 SHA-256、三段历史 `1/1 + 3/3 + 2/2 = 6/6`、本次 `direct0 / solid0 / alpha1`、累计上限7及服务端冻结的完整停止条件。

批准和开始分别由明确按钮触发：批准只提交 `/alpha-single/approve`，开始才提交 `/alpha-single/start`。审阅依据草稿在同次视图返回及同工程快照重绘时保留，冷打开读取已保存提案和批准。已登记任务显示原请求与真实状态；未知请求、通信结果不明或归属漂移保留原记录并只读核对。原准备保存中断仅沿同一批准与任务身份补存。本次任务结束后继续显示单次预算及历史，不产生下一轮入口。

共享部分只增加新审阅状态的作用域清理、草稿读取、新 kind 的预算摘要及新入口条件。旧 `renderSuccessor`、`renderIntermediate`、历史查看和复用行为保持；所有未修改行的原字节及混合换行保持。界面模块差异为77行新增、5行删除。

## TDD 证据

测试使用 `test/editor/component-alpha-single-ui.test.js`，通过面板公开 DOM 动作及 API 请求边界运行真实界面模块。API 返回是隔离软件 fixture，不代表真实工程、图片工具或真实透明素材。

每个新增行为切片先观察到失败，再实施最小修改并通过：

| 切片 | Red 的实际失败 | Green |
| --- | --- | --- |
| 入口、预算与实心图审阅 | `single-propose-ended-intermediate` 在当前 DOM 不可达 | 1/1 |
| 草稿、批准与独立开始、反馈与返回 | `single-evidence-*` 不存在，写入 value 失败 | 2/2 |
| 未知返回的安全反馈与终态入口 | 状态仍显示已提交，未匹配待核实原请求反馈 | 3/3 |
| 暂停及待保存记录停止新增范围 | 阻塞记录仍显示审阅按钮 | 4/4 |
| 开始返回归属漂移 | 缺少归属待核对反馈，仍显示开始入口 | 5/5 |
| 开始通信失败 | 结果不明时仍存在再次开始按钮 | 6/6 |

随后补充同工程快照、批准失败及草稿保留、迟到响应与页面/工程/画布/重开作用域、持久方案冷打开、未知快照保全、原准备补存及只读历史回归。单次面板共15项通过；旧透明续作面板30项通过。

```text
node --test test/editor/component-alpha-single-ui.test.js test/editor/component-alpha-intermediate-ui.test.js
45 tests / 45 pass / 0 fail / 0 cancelled / 0 skipped
```

`git diff --check` 通过。本验证的实际图片调用为0，适用范围是隔离软件界面行为。后端权威历史核验、固定工作流和真实4325浏览器入口由对应实施与整体验收记录核对；真实合格PNG及补缺/装配仍以任务07/06最终证据为准。

## 公开入口定位

真实上期任务ID：`f3d3e0ec-0705-4ab4-ab3e-60b8961efc5c`。

| 用途 | DOM id |
| --- | --- |
| 单次续作卡片 | `single-<上期任务ID>` |
| 审阅 | `single-propose-<上期任务ID>` |
| 方案摘要 | `single-review-<上期任务ID>` |
| 批准依据 | `single-evidence-<上期任务ID>` |
| 明确批准 | `single-approve-<上期任务ID>` |
| 明确开始、同批准准备补存 | `single-start-<上期任务ID>` |
| 返回制作记录 | `single-return-<上期任务ID>` |
| 结果不明后的只读核对 | `single-check-<上期任务ID>` |
| 返回原画布 | `generation-back` |
