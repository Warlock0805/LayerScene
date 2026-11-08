# 草稿面板读取与审阅保持

日期：2026-11-08。初始基线：`e3e0f0ec81ecbbeb21009cc038be5fc35b7993af`。

## 行为与根因

关闭面板会使草稿操作代次失效。原实现保留旧卡片，重新打开时又等待聊天目录完成后才重读草稿，因此读取窗口内可见的旧按钮会直接返回，核对原请求没有发生。用户在读取期间已打开审阅时，目录完成后的额外列表刷新也可能替换审阅卡。

离开面板后移除失效卡片，显示草稿读取状态；重新打开时并行读取聊天目录和草稿。草稿入口就绪独立于聊天目录，目录完成不再额外重画草稿。草稿确认、原请求身份和批准依据仍走原公开 API。

## 受控验证

测试边界：编辑器 DOM 操作 → 临时服务真实草稿公开 API → 可见原请求摘要、审阅及返回原功能。使用独立临时工程、`listen(0)`，受控宿主返回仅用于零图片建议；未使用运行工程或真实宿主派发。

- `重新打开聊天且目录仍在读取时，可见的已提交草稿能立即核对原请求`：延迟 `/api/host/projects` 响应。旧实现点击后状态仍为草稿列表，红测失败；修复后核对原业务请求成功，目录完成后摘要仍保留，受控业务投递保持一次。
- `读取聊天目录期间继续草稿，目录完成后保持审阅并能返回原零图片功能`：目录响应保持等待时继续草稿；保留顺序加载时入口无法就绪，红测失败；并行读取后审阅保持，返回界面设计恢复原要求，草稿未提交。
- 已有晚到响应回归改为检查离开后的卡片区为空，并继续验证重开可以审阅，旧响应不会恢复失效审阅。

验证命令：

```powershell
node --test --test-reporter=tap --test-timeout=60000 test/editor/pending-drafts.test.js test/editor/two-workspaces-browser.test.js test/editor/conversation-bindings.test.js test/editor/conversation-availability.test.js
```

结果：44/44，通过。`node --check public/editor/app.js`、`node --check public/editor/pending-drafts.js`、`git diff --check` 通过。

同步 `9b320d8` 后，两个新增回归及跨工程确认、离开后继续、零图片建议恢复共 5/5 通过。随后同步仅证据集成 `274d270`，功能与测试文件保持同一版本。

本轮结果是执行全部真实编辑器模块的浏览器边界替身及临时 HTTP 验证；实际 Chrome 的同类问题来源由主代理保留在 `02-rea-review-loading.json`、`02-rea-stale-draft-scope.json` 和 `02-rea-real-unreachable-original-check.json`。修复后的实际 Chrome 复验由主代理在统一产品服务取得，不能以本轮受控结果代替。
