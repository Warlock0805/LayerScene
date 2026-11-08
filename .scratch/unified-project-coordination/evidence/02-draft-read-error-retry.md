# 草稿读取失败反馈与重试

日期：2026-11-08。初始基线：`671d5678a1e53dccfdbf447efcf8d21a692dd1dd`。

## 行为

草稿读取失败时，在草稿区展示真实失败原因和“重试读取草稿”入口。重试失败后入口继续可用；成功后恢复当前工程的草稿与原请求记录。读取异常在该边界处理，打开面板的并行流程可以正常结束。需要先刷新列表的审阅入口仅在本次读取成功后继续。

失败反馈沿用工程、页面、面板代次及读取序号核对；晚到旧错误不更新当前视图。离开面板或成功恢复列表时收起重试入口。草稿内容、原输入和原请求身份继续由原公开 API 保存，目录与草稿并行读取及当前审阅保持适用。

## 受控验证

测试边界采用已确认的编辑器 DOM → 公开草稿读取 API。执行全部真实编辑器模块，临时工程服务使用 `listen(0)`；只在 HTTP 读取边界注入一次或持续 500 响应，服务内草稿仍为真实持久记录。宿主业务返回采用零图片受控传输。

- 红测：新增“重新打开草稿读取失败时展示原因并可重试，保留原请求及未提交输入”，初始实现状态仍为“正在读取本工程草稿…”，与明确失败预期不符，1/1 失败。
- 绿测：同一读取失败切片验证目录仍在读取时错误已可见、并行打开流程正常完成、持续失败可再次重试、恢复后核对同一原业务请求，以及未提交草稿返回界面设计保留原输入；业务投递保持原来一次，草稿意图保持原值。
- 旧错误隔离：分别在切换工程、切换页面、离开后重开期间延迟返回读取失败；新视图已进入草稿审阅时释放旧响应，当前审阅节点、提示及输入保持，重试入口保持收起，原草稿未提交。

定向新增回归：4/4 通过。相关组合：48/48 通过：

```powershell
node --test --test-reporter=tap --test-timeout=60000 test/editor/pending-drafts.test.js test/editor/two-workspaces-browser.test.js test/editor/conversation-bindings.test.js test/editor/conversation-availability.test.js
```

`node --check public/editor/pending-drafts.js`、`node --check public/editor/app.js`、`git diff --check` 通过。

Windows 测试把 `TEMP`、`TMP` 指向本工作树下 `.scratch/test-temp`，在平台许可后执行本地临时 HTTP；普通 Node 子进程不启动 Codex 或 Windows 沙箱账户初始化。图片调用为 0。实际 Chrome 与统一产品服务的验证由主代理独立取证，本受控结果不替代该验证。
