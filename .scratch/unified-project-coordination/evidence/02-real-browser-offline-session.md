# 真实浏览器断连与草稿保全

日期：2026-11-08。产品地址 `http://127.0.0.1:4325/`，运行源码 `d23866b`，原服务 PID 14236。服务使用宿主实际重开前的真实连接；连接摘要与不可达 API 证据见 [原连接核对](02-real-old-connection-unreachable-api.json)。没有构造宿主替身或伪造连接端点。

浏览器取证使用 REA 启动的 Chrome 156 临时独立配置，访问同一正式产品。记录的 `authority:controlled-replay` 表示真实浏览器自动操作，不能当作内置浏览器、人工操作或真实图片调用。每个场景结束均终止工具拥有的 Chrome 进程。请求正文、响应正文与头字段值未采集。

## 已观察行为

- [聊天面板](02-rea-chat-open.json)记录打开专项工程、进入项目与聊天及更多选项；[截图](02-rea-chat-open.png)保留实际界面。
- [真实不可达与原记录按钮](02-rea-real-unreachable-original-check.json)中，`conversation-planning-check` 实际调用公开 availability，页面显示“暂时不可达”，原普通文字保持选中。后续原记录按钮没有产生预期 GET；该场景未完成，交独立实施者复现。
- [草稿读取场景](02-rea-review-loading.json)发现目录初始化的晚到刷新清除了正在审阅的卡片；[原旧草稿](02-rea-stale-draft-scope.json)在等待目录后可以审阅，但原参考与批准依据已变化，因此确认后继续保持保护，不强行更新其冻结依据或启动业务。
- [零图片建议的断连提交](02-rea-offline-zero-image-input.json)从“界面设计”输入当前专项要求并点击“获取设计建议（零图片）”，真实 `/pending-drafts/79c5e2f6-67c1-4120-b2ec-22ed710fdcbc/submit` 返回 409，界面提示草稿已保存。该场景所有动作成功；[截图](02-rea-offline-zero-image-input.png)与可访问界面保留原画布及保存提示。
- [同一新草稿的公开状态](02-browser-draft-before-reconnect.json)为 ready、revision 2，原操作摘要 `f2ed3fb6198a8130e9d4b2aca67dec683687cda61f2c71a21a7c651536ff81c8`，没有 requestId、业务引用或自动准备。组件任务仍为 5、在途为 0，图片调用新增 0。它尚未取得业务请求身份；不能称为已经派发或执行完成。

页面 1 的整体摘要 `4bd4fc86d78424d2cd86eaa5ca580cd36694edf3e89e972515fbc5f841380533`、实例摘要 `4d1e352c4b9118d418dffe0eb8ed59eabf9bae6f5e01db8137866cd0aab26082` 与断连前基线一致。原已完成请求 `suite-b51153e62c8a2e3f1aa5898b04b284e515399b1467e448617bf266a5d566ebab` 保持独立，只能核对其既有记录。

## 验收状态

真实不可达提示、当前零图片输入保全及正式提交 409 已观察。初始化草稿卡片的可用性、明确失败原因、返回画布、恢复连接后沿同一草稿恢复，以及原已完成业务的浏览器核对仍待补齐。未因此关闭任务 02。
