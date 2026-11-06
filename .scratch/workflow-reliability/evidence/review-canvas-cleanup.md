# 画布修订请求回写与夹具生命周期验证

基线 `16cbe57a1324cb866aae33a6101e2ea38b73f303`，产品源码与 `f81e181` 相同。修复版本 `155fe1e6d96fe076d1a118dd5af5fc02c73e8fdf` 仅修改 `test/editor/canvas-workbench.test.js` 中“选中图片可先审阅具体新增范围，受控明确确认后只提交冻结当前PNG的独立批准”用例。

## 原始复现与归因

正常本机回环 HTTP 权限下运行：

```powershell
node --test --test-force-exit --test-name-pattern="选中图片可先审阅具体新增范围" test/editor/canvas-workbench.test.js
```

原例 1 项失败，退出 1，4209.0572 ms；[原始记录](review-canvas-cleanup-repro.log)。全部业务断言执行后，`t.after` 删除自己创建的 `ls-workbench-*` 临时目录时发生 `ENOTEMPTY`，并非 PNG、批准或页面提交状态断言失败。

只读探针通过 Node 的进程内预加载包裹 `ProjectService.save/writeProject` 和该临时目录的 `fs.promises.rm`，保留原函数参数、返回值及异常；没有更改产品或测试文件。探针仍复现相同 `ENOTEMPTY`，退出 1，4033.9144 ms；[完整探针记录](review-canvas-cleanup-probe.log)。关键顺序为：

| 时间（相对清理开始） | 实际事件 |
| --- | --- |
| 0 ms | 临时目录清理开始，`service.saving` 当时为空 |
| +29 ms | 原请求 `finish(queued)` 的持久链经 `component-generation.js:537` 开始 `service.save` |
| +38 ms | 同一保存完成 |
| +47 ms | 目录清理返回 `ENOTEMPTY` |

`src/bridge/server.js:114` 收到原 transport receipt 后进入 `finish`；`finish` 在 `:69-71` 串联请求记录保存与 `onRecordChange`。页面的“已提交”和 envelope 到达不代表这条链已保存完成。测试的 HTTP server close 只关闭服务并清除计时器，没有等待这条已有持久链，因此开始清理后仍产生文件。只在清理前等待当时的 `service.saving` 为空不能覆盖尚未进入保存的请求链。

## 原请求读取与整文件结果

测试保留原调用数、冻结 PNG 版本、修订描述、原批准唯一性和页面反馈断言，并追加既有接口读取：

1. 读取原 component bridge binding，使用其页面 session token。
2. GET 原 envelope 的 requestId；既有 `src/bridge/server.js:346-352` 等待该记录的 `persisting`。
3. 断言 HTTP 200、`queued`、相同 requestId、相同 targetThreadId，以及与原独立批准相同的 `context.approval.id`。

测试没有等待固定时长，没有增加清理重试。产品业务、持久化和关闭实现保持。

```powershell
node --test --test-force-exit test/editor/canvas-workbench.test.js
```

结果：17/17，通过，退出 0，18935.7192 ms，fail/cancelled/skipped 均为 0；[整文件原始记录](review-canvas-cleanup-final.log)。该运行中的文件内容与提交 `155fe1e` 相同。测试服务使用独立临时端口；完整产品服务由主代理维护。

此证据证明单例原输入的清理竞争与上述等待边界修复。主代理正在运行的 `regression-03` 继续保留其固定版本和原始日志，最终完整结果单独记录。
