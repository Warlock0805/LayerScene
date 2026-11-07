# S03 首次相关回归记录

日期：2026-11-07。源码基线为 `a2eb24a` 加 S03 当时工作区改动。运行在独立工作区，使用临时工程和独立随机端口。

## 命令

```powershell
$env:TEMP=(Resolve-Path .scratch/test-temp-current-session).Path
$env:TMP=$env:TEMP
node --test test/editor/current-session.test.js test/editor/host-diagnostics.test.js test/editor/host-routing.test.js test/editor/manual-binding.test.js test/editor/conversation-bindings.test.js test/editor/local-codex-identity.test.js test/editor/local-codex-probe.test.js test/bridge/current-session-delivery.test.js test/editor/portable-project.test.js test/editor/component-production-workflow.test.js test/editor/page-closeout.test.js test/editor/analysis-closeout.test.js test/editor/routed-request-compatibility.test.js
```

初轮未重定向终端输出到文件；原始工具输出留在本子任务聊天记录，其中间部分受工具输出预算截断。本文件保存当时可见原始失败片段和摘要，不表示完整原始日志。

## 原始失败片段

```text
✖ 制作执行身份与装配冻结范围随工程保存重开和备份恢复保全，副本只能查看原许可来源 (343.9356ms)
ℹ tests 212
ℹ suites 0
ℹ pass 211
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41410.1864

test at test\editor\component-production-workflow.test.js:178:1
✖ 制作执行身份与装配冻结范围随工程保存重开和备份恢复保全，副本只能查看原许可来源 (343.9356ms)
  AssertionError [ERR_ASSERTION]: {"error":"本地服务暂时无法处理请求。"}

  500 !== 200

      at Object.analyze (file:///E:/LayerScene/.scratch/worktrees/current-session-integration/test/editor/component-production-workflow.test.js:37:299)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async TestContext.<anonymous> (file:///E:/LayerScene/.scratch/worktrees/current-session-integration/test/editor/component-production-workflow.test.js:179:33)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 500,
    expected: 200,
    operator: 'strictEqual',
    diff: 'simple'
  }
```

## 后续单列复核

```text
node --test --test-name-pattern="制作执行身份与装配冻结范围" test/editor/component-production-workflow.test.js
✔ 制作执行身份与装配冻结范围随工程保存重开和备份恢复保全，副本只能查看原许可来源 (793.6559ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ duration_ms 950.3332

node --test test/editor/component-production-workflow.test.js
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 27020.0908
```

初次通用 500 没有暴露可确定的低层错误，根因仍未确定。后续通过只描述后续运行结果，不替代初轮失败记录。
