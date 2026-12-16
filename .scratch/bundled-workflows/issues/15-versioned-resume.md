# 15: 跨版本制作与中断恢复

**What to build:** 在升级、服务中断及任务暂停后，按原工作流版本、制作执行期和批准恢复原请求，保留已完成成果、真实调用和待核对状态。

**Blocked by:** 01 随附工作流检查与恢复

**Status:** ready-for-agent

**Resolution:** completed

[工作流内置与组件识别统一规格](../spec.md) · 用户故事 7、39、40、47、48

- [x] 以隔离新旧版本验证排队、执行、暂停、待回执和重新打开的任务。可追溯到准确的原图、清单、版本指纹、授权和原请求。缺少匹配版本只暂停相关执行并说明恢复路径。
- [x] 单图、批量和继承增量均保持原图片级委派。一张图由同一协调者负责，同系列串行，独立系列同时最多两图。每次 alpha 由独立无历史执行者处理，宿主缺能力时保留原限制。
- [x] 使用合成回执覆盖 503、合法超时、迟到结果和过期租约接管。已启用五次策略的任务前四次符合条件的异常暂跳过，第五次暂停。有效回执按原账本清零，旧契约按原批准执行。
- [x] 恢复前后对照合格件、已用额度、剩余额度和连续异常。未知结果不重发，重复通知或并发刷新不重复入账，服务重开后能自动回接已核实成果。
- [x] 回退规则、重开工程或切换执行者均不能重置预算、放宽审核或获取另一原请求的执行权。保留手动刷新、调用证据和已保存成果。

## Comments

### 2026-12-16 · 跨版本制作与回接

- 制作确认记录随附版本、总指纹、逐文件摘要和制作阶段。图片协调者领取时核对原请求并取得安装目录中的 `workflow.skillFile`。沿用版本绑定引入前的图片任务包时，按随附的 `black-white-pair-ui-assets-2026-12-16-optimized` 及其发布指纹核对。原批准、契约、调用及补充策略保留原字节。
- Node.js 24.22.2 执行 `node --test --test-concurrency=2 test/editor/component-handoff.test.js test/editor/batch-component-handoff.test.js test/editor/component-auto-sync.test.js test/editor/component-production-plugin.test.js test/editor/component-usage.test.js test/editor/component-alpha-isolation.test.js`，17 项通过。独立服务用临时端口重开，核对旧版本排队、新任务版本、工作台交接、同系列串行、独立两图、单次 alpha 领取、回执保存与计量。在批准 3 次、已用 2 次、剩余 1 次、连续异常 1 次的暂停点移走旧版本，核对相关任务暂停及恢复提示。其他图仍能确认，恢复原版本后并发刷新保留同一调用，明确继续后仍需核对未知结果。自动回接只计一次已核实的合格件。
- 执行 `node --test --test-concurrency=2 --test-name-pattern="连续五次异常|各图使用同一份整批确认|跨图版继承缺素材" test/editor/canvas-component-production.test.js test/editor/canvas-batch-component-production.test.js test/editor/image-version-restoration.test.js`，3 项通过。整批只登记第一张图后切换随附版本，第二张图仍按第一张的原确认和指纹登记。继承修订重新识别后只交接 C01、上限 1 次。合成回执使用 4 次 503 及第 5 次合法超时，过期租约接管后迟到回执清零连续异常，重复回执保持 5 次预留、1 份有效回执。旧契约及补充策略按原确认核对。
- `component-production-workflow` 与 `image-version-restoration` 的暂停恢复、执行者隔离、备份恢复及继承定向回归共 8 项通过。广泛回归 54 项通过，另 8 项按原配置跳过浏览器和外部实物样本。以上为隔离工程、真实本地脚本与合成回执，实际安装插件和统一编辑器联调由综合验收记录，真实模型及生图质量未测。

### 2026-12-16 · 版本 002afe86 审查待复核

依据[双轴审查](../review.md)，以下条目需补充验证。已有结果限于原记录中的样本和版本。

- 第 1 项，Standards S1、S3，Spec S4 · 复验切版前后重复登记历史成果、仅当前随附文档损坏、批量初始化后首次登记前切版。原请求须保持准确的工作流依据并只依赖匹配版本。

### 2026-12-16 · 集成快照 `743125e9`

[双轴审查及修复验证](../review.md) · [增量验收](../acceptance.md#审查后复验)

- 第 1 项通过。`a1762e43`、`87d6243d` 核对历史重复登记及首次关联前原版缺件。`6fff5ceb` 核对独立副本。`8f22ac48` 验证外部初始化后首次登记前切版仍沿用冻结制作指纹。沿用原批准、暂停及未知调用证据。
