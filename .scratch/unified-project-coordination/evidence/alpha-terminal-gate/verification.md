# 预算耗尽后的组件制作收尾

基线：`cf94848f143406cadc7549990eebf0d0bb5f5b5f`。

交付前已同步集成 `a93c69c2b8b4a2bc690859fcdac18ec41a239736` 与 `22e95b4410ee8d19d3315e85b243de38c19ae700`；同步提交分别为 `840ca2f`、`6294088`。新增集成内容为现场证据、辅助脚本与待决文档，不改变本次受测源码。

适用范围：任务07的已批准独立后继。现场来源为 `successor-runtime/teal-31f05e17/17-advance-response.json`，其中 solid 一次、alpha 两次已返回并拒审，原冻结账本要求 `mark_failed_without_resend`。

## 公开验收边界

沿已批准的 `/api/component-codex/callback/<requestId>` 与工程 HTTP 查询接口测试，使用独立临时工程、`listen(0)` 和受控外部返回。图片保存通过公开 `saveAlphaReturn` 入口完成；没有实际图片工具调用。本报告证明软件协议行为，真实样本的视觉审核与产品验收另行记录。

## 行为

- 外层组件推进先读取原冻结账本的下一动作。只有准备或预留新调用、解析可重试质量失败时，才强制核验 alpha 全新隔离执行者。
- 适配器对 `mark_failed_without_resend` 直接执行原工作流收尾。实际 alpha 新派发继续核验全新 `fork_turns="none"` 执行者与保存链路。
- 原冻结工作流资源保持原字节，原调用与审核、前驱任务、预算及素材语义沿既有账本保留。

## TDD 证据

1. [原始红例](01-red.txt)：新增预算3次全部返回且两次 alpha 内容拒审后，不提供新执行者直接推进，公开入口返回409“alpha需要全新fork_turns=none隔离执行者”。
2. [适配器红例](02-adapter-red.txt)：外层门禁修复后，纯收尾继续被适配器的就绪检查拒绝。
3. [收尾绿例](04-terminal-green.txt)：同一公开路径通过。预算仍为3次，重复收尾无新 work，原 attempt 保持，缺件为 C01，failed 回调后图级 owner 释放，前驱任务不变。
4. [保全绿例](03-preservation.txt)：剩余 alpha 拒绝缺少 ready、继承历史、缺少委派证明与重复执行者；保存受阻仅补存同一返回；未知调用即使提供全新执行者也不重发。两项测试通过。
5. [既有 alpha 边界](06-alpha-boundaries.txt)：5项通过，覆盖原批准阶段上限、首次隔离证明、原预留成功后外层中断恢复、solid 合格后的方向替换、已发 alpha 的迟到接收与停止重试。
6. [完整后继与隔离回归](05-regression.txt)：17项通过，覆盖独立准备与冷恢复、并发与未知、原批次暂停、独立批准、solid 停止与提前透明交付、alpha 重试与预算收尾、原材料漂移及独立返回完整性。与上述既有 alpha 边界合计22项通过。

静态检查：`git diff --check`、`node --check src/editor/component-generation.js` 与 Python AST 语法解析均通过。

运行命令与范围：

```text
node --test --test-name-pattern='后继两次alpha均内容失败' test/editor/component-fallback-successor.test.js
node --test --test-name-pattern='后继alpha每次隔离唯一许可|后继alpha调用未知' test/editor/component-fallback-successor.test.js
node --test --test-name-pattern='原批准较小阶段上限|图片级alpha在许可消费前|原alpha预留成功|solid合格后的替换|已发出的隔离alpha' test/editor/component-generation.test.js test/editor/component-image-coordination.test.js
node --test test/editor/component-fallback-successor.test.js test/editor/component-alpha-isolation.test.js
```
