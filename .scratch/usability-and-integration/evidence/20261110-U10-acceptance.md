# U10 单实例修订与明确同步验收复核

日期：2026-11-10。实施工作树：`E:/LayerScene/.scratch/worktrees/ot-u10-20261110`，分支 `codex/ot-u10-20261110`，复核起点为集成 `9d17ce33`。

## 结论及证据边界

本票现有软件流程的独立零图片验证已通过，未发现需要补修的具体行为缺陷。当前交付为验收证据与真实样本提案，生产代码和测试代码保持。真实局部新版本、固定产品入口操作、真实跨页同步及同一结果的产品冷重开仍待主代理验收，任务保持开放。

测试采用已确认的高层边界：画布操作 → 认证HTTP → 公开工程应用服务 → 可观察工程与持久记录。仅宿主、DOM、图片返回及必要文件系统故障为受控边界。测试使用独立临时工程与 `listen(0)`，未启动产品服务；新增真实聊天、外部消息、图片调用均为0。

## 适用条件逐项核对

| 条件 | 本次已证 | 待主代理验证 |
| --- | --- | --- |
| 单实例明确选中，经组件职责提交，对应原版本与独立预算 | 真实编辑器脚本检查明确审阅、首次准备、草稿回到原实例、独立批准、唯一派发和角色路由；组件生成核心核对具体版本、单件预算及执行门禁 | 固定4325实际选中已有合格组件，经真实工程主聊天完成本次局部修订 |
| 比较、采用、恢复，保留其他实例、布局、历史，查看零调用 | 既有候选脚本及公共服务复核采用/恢复、保存失败补存、幂等、其他对象保护、原图异步读取期间撤销、保存重开 | 实际观察新的局部PNG质量并在产品采用、恢复；首次制作与后继补缺不替代 |
| 同步先显示范围，只更新勾选项，变化与失效准确反馈 | 两页四实例预览默认未选、勾选范围、冲突/锁定/素材缺失、冻结后新增实例、返回定位、保存受阻原操作补存及重开保持均通过 | 在真实局部候选上显式选择跨页实例，保留至少一个未选实例 |
| 在途返回不覆盖新选择和人工编辑，失败可返回 | 旧审阅迟到、切换实例/页面/工程、编辑再撤销、异步源图读取、保存失败恢复及焦点返回均通过 | 产品实际操作与该真实候选的在途归属记录；故障条件不要求新增图片制造 |
| 保存重开，采用/同步/未选绑定与历史保持 | 公共服务重建、编辑器冷页面、同步/恢复持久记录与布局检查通过 | 同一真实样本的保存、列表重开和产品进程冷重开 |

## 当前验证结果

1. 9组原有适用测试共96/96通过，失败、取消、跳过、todo均0，耗时99548.2493毫秒。完整结果：[工作流日志](20261110-U10-tests-local.log)。

```powershell
$env:TEMP=(Join-Path (Get-Location) '.scratch/u10-test-tmp')
$env:TMP=$env:TEMP
node --test --test-concurrency=2 test/editor/component-revision-workspace.test.js test/editor/component-version-reuse-workflow.test.js test/editor/version-sync.test.js test/editor/instance-candidates.test.js test/editor/role-routing.test.js test/editor/pending-drafts.test.js test/editor/design-conversation-start.test.js test/editor/component-analysis-workflow.test.js test/editor/component-production-workflow.test.js
```

2. 组件生成核心65/65通过，失败、取消、跳过、todo均0，耗时636251.8876毫秒，覆盖预算、局部候选、迟到和恢复保护。结果见[生成核心日志](20261110-U10-generation.log)。命令为 `node --test test/editor/component-generation.test.js`，TEMP/TMP与上述一致。

3. 环境限制与产品结论分别处理：首次默认沙箱临时目录的工程原子替换报 `EPERM`；将TEMP/TMP限定工作树后公共服务候选6/6通过。沙箱HTTP仍报 `connect EACCES 127.0.0.1`；经平台批准后以普通Node进程复核上述96项通过。没有重启或初始化独立Codex环境，也没有调整沙箱账户与隔离配置。受阻尝试不作为产品缺陷或红绿修复证据。

4. 交付前快进同步最新集成 `c03b7592`，共享app、草稿及资料核对入口有变化；以同一9组命令复验98/98通过，失败、取消、跳过、todo均0，耗时76615.4992毫秒，见[集成定向日志](20261110-U10-integration-tests.log)。新增的两项来自集成中的既有草稿验证；前后两轮不相加。组件生成核心、候选、版本同步模块及核心测试文件在两基线间未变化，65项结果继续适用。本票仅添加证据、样本提案和评论。

## 已有合格组件与最小真实样本

原[集成验收](15-final-implementation-check.md)明确首次两件制作不证明局部新版本；[奖励完整交付](../../workflow-reliability/execution/reward-takeover-20261109/25-final-acceptance.md)的C02已合格，C01后继透明续作和补缺也有真实证据，但均不构成本票真实局部修订。

本次只读核对奖励原工程revision105，四个制作组件的实际原PNG摘要均与各自版本匹配。所选C02请求completed、任务applied，receipt对应具体版本且qualified，原图片级执行期已结束、owner released。其2170×725原PNG的SHA-256为 `1a4abac87f1142a9c694fc338ac7e65dfd539a29a528002fe4c1df9a538f6c5e`。具体ID、布局、原图路径、审核回执及四件摘要见[来源快照](../samples/U10-confirm-button-revision/source.json)。该检查证明已有素材可作验收起点，不是重新进行视觉审核。

另以公开工程应用服务从原正式完整备份导入独立临时工程 `c085fae6-26ca-4b93-b172-03fbef19620a`，`readQualifiedDelivery`读取C02真实合格档案，通过 `createPage`、`placeVersion`明确复用同一原PNG，更换ProjectService后open保持具体绑定及空职责绑定。此检查使用真实既有备份和审核文件，没有替换图片或宿主边界；完成后只移除本次临时工程，原工程保持。结果见[真实合格来源公开复用](20261110-U10-real-source-reuse.json)。该证据证明既有素材在隔离工程可继续使用，不证明新的局部修订或真实产品操作。

[确认按钮修订提案](../samples/U10-confirm-button-revision/proposal.md)提供一件组件清单、三实例两页面范围、独立逐件1次/合计1次预算、合格/失败/未知停止条件以及比较、采用、恢复、显式同步与冷重开操作。需要主代理审阅新目标、隔离样本工程及独立批准后执行；本轮不继承任何旧额度。

### 2026-11-11 固定地址零图片现场

固定地址实际选中C02实例3cdcb2b5及2170×725源版本，填写仅边框加粗，准备未批准范围提案e3f45a48；返回输入保持。未确认提交、未产生局部候选；同步入口准确显示不足两个合格版本，没有制造第二版本或同步证据。 当前事实见[分路线记录](../../open-tasks-20261110/canvas-local-browser.md)。本记录原受控/临时浏览器边界保留，当前补足的正式产品点验不代替真实宿主及图片质量。
