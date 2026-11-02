# 临时测试服务端口验证

来源 `ticket/21-export` 提交 `f3d45762c8cbf287d3d44e89eb62b7fce37e2f4f` 已由 `9982dcb91aa6d23d40a9927adacf3a16aacabe93` 以 `--no-ff` 合入基线 `5faf72b045816b6872b368bcc14a3f6c881543c0`。来源差异仅涉及 12 个 `test/` 与 `test-support/` 文件；产品代码、固定产品地址与既有验收文档保持基线状态。

## 测试服务约定

- 每次分配均通过工厂创建新服务，使用 `listen(0,'127.0.0.1')` 分配临时端口。
- 只有实际分配端口位于 Fetch 禁用列表时，关闭该服务并重新分配；最多分配 8 次。其他监听错误原样抛出。
- 禁用列表与本机 Node v24.22.2 内置 Undici 的 82 个端口逐项一致。Fetch 自身的保护规则保持生效。
- 重选记录实际端口、地址及次数；编辑器首次页面读取失败附实际地址并保留原始错误原因。
- 受控首个禁用端口为 6000；之后允许系统继续分配任意临时端口，测试按实际拒绝次数核对工厂调用数和诊断数，并通过最终真实 Fetch 读取验证可达。连续 8 次禁用端口、未知启动错误与初读错误原因分别具有独立预期。

## 验证结果

合并后执行：

```text
node --test test/test-server.test.js test/editor/canvas-workbench.test.js test/editor/export-panel.test.js test/editor/http.test.js test/editor/page-export.test.js test/editor/scene-assembly.test.js test/editor/scene-redesign.test.js test/editor/scene-visuals.test.js test/editor/style-versions.test.js
```

70/70 通过，0 失败、0 跳过，耗时 31647.1456 ms。完整输出为 `fetch-port-fixture-merge-targeted.log`。最终 helper 测试断言经 `node --test test/test-server.test.js` 验证 3/3 通过，耗时 113.3906 ms，完整输出为 `fetch-port-fixture-helper-final.log`。12 份来源 JavaScript 语法检查、差异检查与产品目录保持检查通过。

测试使用独立临时工程、系统分配端口及受控外部依赖。实际制作工程、产品服务与真实请求由主代理统一维护。

## 历史证据边界

既有两次 `bad port` 观察均没有记录实际数字端口。当前受控测试中的 6000、6667 是复现输入，不代表历史故障的实际分配端口。历史原始堆栈和全仓结果继续按各自代码基线引用。
