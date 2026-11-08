# 独立透明续作同事务快照接续

## 范围与依据

修复分支：`codex/intermediate-snapshot-fix`；独立工作树：`.scratch/worktrees/upc-intermediate-snapshot-fix`。
实施基线：`0683417c93df4374680378d5e08286cc48bc77c8`；交付前同步集成：`1c5eff161fd07567a0534992cb9efa54f3226181`。

依据：[正式规格](../spec.md#已审合格solid的独立透明续作)、[任务07](../issues/07-isolated-alpha-fallback.md)、[独立审查](review-intermediate-ui.md)、[冻结提案](../samples/alpha-intermediate/proposal.md)和[用户批准](../samples/alpha-intermediate/approval.json)。改动范围为 `public/editor/component-generation.js`、`test/editor/component-alpha-intermediate-ui.test.js` 及本证据。

## 已验证行为

- 用户明确批准后，若后台快照先于 `/approve` 响应呈现相同批准，当前待完成操作继续保留。响应与快照逐项核对 `id`、`proposalId`、`predecessorTaskId` 和 `requestId` 一致后，同一次点击自动提交一次 `/start`，原批准依据按输入提交。
- `/start` 等待期间，同一批准、请求、前驱、组件、页面、清单及界面版本的准备或排队快照接续原操作。已观察的任务ID继续固定，原成功返回只有身份一致时才进入当前工程，并显示提交成功反馈。
- 等待中的按钮保持禁用；快照与响应不会触发第二次批准、开始或新增图片调用。准备保存失败后显示原错误并恢复同批准补存入口；排队后显示已登记状态，未知状态保留原请求供核对。
- 其他批准、请求或任务身份漂移，以及切换工程、页面、界面版本、画布或面板会话，继续阻止迟到响应覆盖当前视图。原方案审阅、输入保存和返回路径保持可达。

## TDD 与验证

测试边界沿已确认的真实 `initComponentGeneration` root DOM、`observe/open/refresh` 和公开 API。测试加载真实面板、页面归属及 disclosure 模块，外部响应通过可控 Promise 控制时序；节点查询从当前 root 遍历。

红→绿记录：

1. 批准响应前先观察同一批准快照：修复前 `/start` 为 `0`，预期为 `1`，测试明确失败；逐字段核对同次批准后通过。
2. 开始响应前先观察同一准备任务快照：修复前当前任务 `requestStatus` 为 `undefined`，预期采用成功返回的 `queued`，测试明确失败；接续原开始事务后通过。
3. 已观察准备任务ID与开始返回任务ID不同：增加边界检查前实际采用了 `other-task`，预期保留 `new-alpha`，测试明确失败；核对已观察任务ID后通过。

最终独立检查：

```text
node --test test/editor/component-alpha-intermediate-ui.test.js
30 tests, 30 pass, 0 fail，约173ms
```

原16项用例全部保留。新增14项覆盖：批准与开始的同事务提前快照、批准方案/请求漂移、同事务 queued/unknown/保存失败、其他任务的请求/组件/页面/清单/界面版本/批准漂移，以及已观察任务与返回任务ID不一致。

相关面板定向回归：

```text
node --test --test-name-pattern='^制作面板可审阅独立预算|^面板在后继准备保存失败' test/editor/component-fallback-successor.test.js
2 tests, 2 pass, 0 fail，约22.66秒
```

默认沙箱首次因 localhost `EACCES` 阻止执行；通过平台批准后在独立测试 `listen(0)` 服务上完成两项回归。同步最新集成仅带入既有审查报告和软件门禁记录，产品源码及上述测试输入保持适用。`git diff --check` 通过。

## 验收边界

以上属于独立受控软件验证。真实浏览器、原工程保存核对与同址升级由主代理后续执行；本次未访问产品服务、真实工程、私有信封或图片工具，也未启动独立 Codex 环境。实际新图片调用保持0/2，正式规格、原批准、任务07/06及软件门禁的收尾结论由主代理按独立复核和真实验收记录处理。
