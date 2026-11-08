# 聊天核验结果与初始读取

日期：2026-11-08。实现基线：`83c54f1ccacbd10458d947b8a5b7505aacac053e`。

## 最终行为

“核验当前聊天”在初始连接与目录仍在读取时即可使用。返回的真实不可达状态及核验时间保持显示，较早发起的读取不会恢复旧快照。读取回写核对当前工程、页面和面板代次；业务请求、草稿批准与持久归属继续使用既有接口。

## 根因与回归

1. 初始连接读取完成后还会调用项目更换检查。该路径对普通连接返回也先执行 `onMetadata`，将没有运行时可用性信息的快照交给编辑器，覆盖刚核验的结果。现在只接受 `project-change` 返回作为项目更换元数据。
2. `readState` 会并发读取聊天状态和草稿。旧聊天状态响应在新的核验读取完成后才返回时，原实现仍写入旧结果。现在通过读取序号、面板代次及工程/页面范围核对当前显示的有效响应；过期响应仍返回给原调用者，但不回写显示。

新增两个公开边界回归，均经历 red → green：

- 初次连接读取期间核验聊天：延迟真实 `/manual-binding` 响应；点击核验先显示“暂时不可达”，释放初始响应后仍保留状态和核验时间，返回画布保留原输入。旧实现最终恢复“待核对／尚未核验”。
- 初次聊天状态晚于新核验返回：延迟初始 `/conversations?editorContext=1` 响应；新的核验读取返回后释放旧响应，最终保持新结果。旧实现最终恢复“待核对／尚未核验”。

两条回归的受控业务投递数均为 0。

## 验证

通过浏览器边界替身执行真实编辑器模块，HTTP 使用 `listen(0)` 临时服务及隔离工程；不使用运行工程和产品服务。实际 Chrome 复验由主代理沿统一地址取得。

```powershell
node --test --test-reporter=tap --test-timeout=60000 test/editor/conversation-availability.test.js test/editor/conversation-bindings.test.js test/editor/pending-drafts.test.js test/editor/two-workspaces-browser.test.js
```

结果：50/50 通过。原始输出：[测试记录](02-chat-state-readiness-tests.tap.txt)。`node --check public/editor/conversation-workbench.js`、`git diff --check` 通过。
