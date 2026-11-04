# 工作流最终审查与依赖准备验证

2026-11-04，最终双轴审查固定比较实施前基线 `d0c8520721f9cb228eed5e3dd94171b5d8397bf8` 与集成版本 `62f71ad98bc59ed9ea6ba7f0171b7d7d97a36542`。修复从该集成版本建立独立工作树，范围为运行依赖准备、相应公开边界检查及证据链接。

## Standards

审查确认 1 项 P2：`prepareImageDecoder()` 与 `prepare()` 各自向同一运行目录执行 venv 和 pip；只有组件入口对自身请求去重。并发准备可能重复写入环境或因另一入口正在安装而返回失败。受控进程边界的原实现复现为同目录两次 venv、两次 pip。未发现明文规范硬性违规。

两个入口现共享安装 Promise。并发初检较晚完成时也复用该轮安装结果；后续主动准备可以重试失败。安装期间的解释器定位与依赖检查等待准备结束，pip 使用明确的托管解释器路径。安装结束后，图片导入仍单独要求 JPEG/WebP，组件仍单独要求 PNG、裁区及透明合成能力。

修复后的新增检查覆盖两个入口同时起步、安装期间第二入口及只读检查等待、两个方向的共同失败与后续重试，以及两组能力相互独立。已确认发现项的对应行为通过。

## Spec

独立规格审查结果为 0 项发现。本次依赖准备修复不改变规格及任务验收口径；最终集成保留既有任务与证据。

## 红绿证据与验证范围

测试边界为公开 `createWorkflowRuntime()` 返回的准备、检查与解释器定位接口，以及已约定的外部进程注入边界。受控 runner 只在独立临时目录建立解释器标记，不执行实际 venv、pip 或网络安装。

- 首个新增并发检查在原实现下失败：五个就绪结果实际为 `[true,true,false,false,true]`，预期均为 `true`；共享准备后通过。
- 补充的能力独立检查揭示较晚完成的初检会在首轮安装结束后再次安装，原增量实现为 2 次 venv、2 次 pip；按初检所属安装轮次复用后为各 1 次。
- 新增 6 项检查通过，覆盖真实可观察的就绪、失败反馈、重试及外部运行目录互斥行为。
- 定向下游范围为 `test/editor/component-runtime.test.js`、`test/editor/bundled-workflow.test.js`、`test/editor/batch-image-import.test.js`、`test/editor/component-generation.test.js`，合计 78 项。
- 首次普通沙箱运行中，新增 6 项通过；其余 72 项受本机 HTTP `EACCES` 或临时工程操作 `EPERM` 阻止。随后使用平台批准的普通 Node/Python 测试进程执行同一组检查。
- 同一组定向检查自然结束，退出码 0：**78/78 通过**，失败、取消、跳过及待办均为 0，耗时 `592222.42 ms`。[完整原始输出](final-review-fixes/targeted-green.log)保留全部 78 项及汇总。覆盖固定版本依赖门禁、两种准备入口、兼容环境复用、解码导入及组件生成/审核/恢复的直接下游行为。
- `node --check src/editor/component-runtime.js`、`node --check test/editor/component-runtime.test.js` 与 `git -c core.whitespace=cr-at-eol diff --check` 通过。交付前同步 `codex/workflow-alignment`，结果为已是最新版本，tip 仍为 `62f71ad98bc59ed9ea6ba7f0171b7d7d97a36542`。

定向命令：

```text
node --test test/editor/component-runtime.test.js test/editor/bundled-workflow.test.js test/editor/batch-image-import.test.js test/editor/component-generation.test.js
```

既有固定 `13f19f9e2cb2a209a0c6354fbc004dcffe85843b` 的默认完整回归为 584/584，通过证据仍见[固定版本完整回归验证](final-regressions-validation.md)。本次执行依赖修复的增量定向验证；实际联网安装效果与真实浏览器表现不在受控 runner 的证明范围内。

审查总数：Standards 1 项（P2 并发安装，已修复）；Spec 0 项。
