# 合格中间图透明续作的冻结工作流验证

日期：2026-11-08。基线：`e5c5dabb385e0b14bfbb504863f935aed1989604`；交付分支：`codex/alpha-intermediate-workflow`。交付前已同步集成 `e3b52fd`。

固定版本：`black-white-pair-ui-assets-2026-11-08-alpha-intermediate`。整体文件指纹：`bf5cea194aff54cdd81131eb0aaa01e678dd85066f367ab6648526c234217b54`。新包的 44 个冻结文件逐项摘要与全部 Python 语法通过核对；原 `2026-10-27` 的 43 份文件、原 `2026-11-07-successor` 的 44 份文件（均含 manifest）与基线逐字节一致，见[静态证据](07-alpha-intermediate-workflow-static.json)。

## 接口与约束

`intermediate_workflow.inspect(old_output, expected=None, skill_root=None)` 在独立普通 Python 进程只读加载前次 successor 版本。核验已结束且仍缺透明组件、solid1 实际合格且需要透明化、alpha2 实际失败与全部完整原返回、原 PNG、审核、源图、清单、身份、冻结运行库、owner/run、父锁、阶段锁和未知状态；同时核验原 direct 的权威快照与完整原返回。结果包括 `eligible`、`intermediate`、`identity`、`fallback`、`row`、`confirmation_id`、`solid_review`、`status`，`dispatchGranted:false`。

`two_stage_workflow.initialize_intermediate(source, listing, output, *, intermediate, receipt, owner, run_id, call_limit=2, phase_call_limits={direct:0,solid:0,alpha:2}, identity_specs, fallback_specs, acceptance_profile)` 冻结完整核验快照、独立新批准及原单件质量版本。新输出必须同时独立于最初 direct 和前次 successor。只复制合格 solid 原 PNG 的完整原字节至 `references/C01-solid.png`，作为唯一 alpha 参考；本期阶段只有 alpha，预留从 0 计，保留旧 direct1 与旧 solid1/alpha2 的独立记录。

新透明提示词明确只移除主体外背景，完整实心内面保持不透明，没有真实孔洞，保持轮廓、几何、边框、高光、颜色、材质与原有柔边。预留与消费派发许可前再次核验原材料；第二次 alpha 仅由本期第一次已保存且实际审核的质量失败触发。超时停止新增调用，原未知与同次返回保存、审核、交付及纯终态保持原事务语义。

首次及每次 alpha 的全新 `fork_turns="none"` 执行者、最小包、原始工具参数与完整工具对象保存，由产品原 adapter/隔离协议边界核对；本证据的独立冻结工作流测试不代替该产品边界或实际图片验收。

## 公开 API 验证

测试文件：[component-alpha-intermediate-workflow.test.js](../../../test/editor/component-alpha-intermediate-workflow.test.js)。命令：

```text
node --test test/editor/component-alpha-intermediate-workflow.test.js
```

最终完整运行：10 项通过，0 项失败，耗时 462715.7389 ms。祖先目录独立性的新断言另以同文件 `--test-name-pattern='续作在写文件前'` 验证通过，耗时 62350.8427 ms；该项对应最终包的目录保护改动。

全部夹具使用独立临时目录与普通 Node/Python，通过原公开工作流 API 真实建立 direct 失败、solid 合格、alpha 两次失败及结束的持久账本，再经过新公开接口继续。外部图片返回为明确的受控 PNG 与完整对象；本次实际 `image_gen` 调用为 0。

| 公开行为 | 结果 |
| --- | --- |
| 前次已结束后继的合格 solid、完整原返回、原锁与归属只读核验 | 通过 |
| 独立 alpha2 契约从 0 开始、仅复制原 solid、仅建立 alpha 阶段、冻结透明参数与实心内面提示词 | 通过 |
| 写入前拒绝旧批准、其他质量版本、超出本期阶段预算，以及嵌入祖先历史的输出目录 | 通过 |
| 首轮合格按原 PNG 交付并停止，旧 direct1 与 successor3 保持原记录 | 通过 |
| 两次已保存 alpha 实际质量失败后纯收尾，重复收尾仍为 2 次且没有新 work | 通过 |
| 未知调用保持同 attempt，错误 attempt、阶段或摘要拒收，同次原返回补存后可审核 | 通过 |
| 本期暂停可保存同次已发返回，恢复不预留新调用且保留审核边界 | 通过 |
| 前次未收尾、未知或实际暂停阻止透明续作 | 通过 |
| 完整原返回、solid PNG、审核、源图、清单及锁变化阻止继承；原后继暂停阻止本期首次新增预留 | 通过 |
| 基础设施超时保持原 attempt，拒绝超时回补与新增许可 | 通过 |

TDD 的初始化与核验切片先以缺少新公开接口失败，再完成实现并通过；独立新批准的写入前保护、第二次 alpha 的真实质量失败条件，以及完整谱系的目录保护均保留实际红灯结果，随后以同一公开接口绿验。生成、预留、原返回保存、审核与终态均经过真实本地事务，不用展示快照作为许可或账本替身。

本证据覆盖冻结工作流软件行为与原版本字节保护。产品接入、两轴审查、真实 alpha 工具执行、真实质量验收及工程回流分别由任务07的对应证据记录。
