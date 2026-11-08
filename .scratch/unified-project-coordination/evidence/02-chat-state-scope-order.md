# 聊天状态的范围隔离与快照刷新

日期：2026-11-08。集成基线：`ffece2ae9113f39bd9f97fefbbd293b64a5cdd67`。

## 当前行为

聊天状态读取只在当前工程、页面及面板代次分配显示序号。原操作晚到后继续读取原范围，仍返回真实接口结果供原流程核对，其显示写入与当前面板隔离。等待正式接口的操作保存发起时的面板代次，同工程同页面离开后重开也适用。

普通文字编辑等操作返回的工程快照不含运行时聊天核验。聊天工作台在当前面板、工程、页面及精确绑定仍匹配时，保留最近成功读取的状态和核验时间。更换绑定后清除旧展示状态，新聊天重新核验；展示值不改变服务器身份、业务批准及持久请求。

## 公开边界与回归

测试通过公开 DOM 点击和正式临时 HTTP 服务执行真实编辑器模块；延迟正式接口响应控制返回顺序。六条新增回归覆盖：

1. 原工程核验 POST 等待期间切换工程，当前工程读取先发起，原工程后续读取晚发起；最终当前工程真实状态和时间保留。
2. 同工程同页面离开后重开，原面板核验晚到，最终新面板读取结果保留。
3. 同工程跨页面后，原页面后续读取不影响当前页面最新状态。
4. 核验后添加普通文字，正式工程快照刷新后保留状态和时间。
5. 工程快照包含新绑定时，原核验显示失效；核验新聊天后显示新结果，历史绑定保留。
6. 同范围两次显式核验读取逆序返回，保持后发读取的真实结果。

以上新增受控回归业务投递均为 0。现有初次读取与新核验并发的回归继续通过。

## Red → Green

- [跨工程原始失败](02-chat-state-scope-order-red.tap.txt)：期望当前工程“已归档／核验时间”，实际“待核对／尚未核验”。
- [重开原始失败](02-chat-state-reopen-order-red.tap.txt)：当前范围序号初步隔离后，原面板动作仍可回写新面板；期望新面板读取的“已归档”，实际为旧面板后续读取的“暂时不可达”。补充原面板代次后通过。
- [普通工程快照原始失败](02-chat-state-snapshot-red.tap.txt)：期望保持“可用／原核验时间”，实际恢复“待核对／尚未核验”。补充当前展示状态后通过。
- [最终组合结果](02-chat-state-scope-order-green.tap.txt)：94/94 通过，包含聊天可用性14条、绑定、草稿、宿主路由、首次选择及真实窄窗浏览器回归。

```powershell
node --test --test-reporter=tap --test-timeout=60000 test/editor/conversation-availability.test.js test/editor/conversation-bindings.test.js test/editor/pending-drafts.test.js test/editor/host-routing.test.js test/editor/first-chat-selection.test.js test/editor/two-workspaces-browser.test.js
```

`node --check public/editor/conversation-workbench.js` 和 `git diff --check` 通过。所有 HTTP 验证使用 `listen(0)` 与独立临时工程；真实窄窗浏览器使用独立配置。产品服务及运行工程的实际复验由主代理单独记录，本证据不替代产品实测。
