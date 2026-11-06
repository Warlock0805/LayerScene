# 冻结工作流的指纹核对契约

固定源码与测试版本：`1858aae`，基于集成版本 `cf5c90f`。

分析与组件制作队列消息明确采用 `src/editor/component-runtime.js` 的现有 `workflow()` 定义：核对冻结 `version`；收集 `SKILL.md`、`scripts/` 下全部 `.py` 与 `references/` 下全部 `.md` 相对路径并排序；路径集合与 `manifest.files` 相符，逐文件原字节 SHA-256 与对应值一致；随后对排序映射 `JSON.stringify(Object.fromEntries(paths.map(p=>[p,manifest.files[p]])))` 的 UTF-8 字节求 SHA-256，结果等于 `context.workflow.fingerprint`。

队列消息继续明确领取前连通检查、可审批执行路径、平台拒绝停止、未知领取原记录核对以及同一任务身份。该说明复用现有校验定义，保持原冻结版本与执行协议。

```powershell
node --test --test-force-exit test/local-callback-queue.test.js test/component-resume-queue.test.js
```

在上述固定版本运行：退出状态 `0`，`3/3` 通过，`0` 失败、取消或跳过，耗时 `1372.0241 ms`。完整输出见 [定向运行记录](workflow-fingerprint-directed.log)。测试通过真实受控队列进程核对最终消息及组件原请求接续；其结果证明消息契约和接续行为，实际宿主操作与审批仍由独立运行证据说明。
