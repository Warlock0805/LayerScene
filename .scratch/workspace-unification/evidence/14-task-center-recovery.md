# 任务中心与原任务恢复验收

## 实现与范围

任务中心承接分析、视觉稿和组件制作原请求的状态读取、核对、已知返回补存、原协调恢复、原预算续作及分析结束等待。任务按工程、界面、版本、批准、工作流与原聊天显示依据；明确失败、质量待审核、未知、原返回待保存、完成及结束等待分别表达。新任务由对应功能重新明确提交。

组件制作保留原任务证据、原 PNG 和预览，只读打开及刷新不执行恢复核对。工程删除受阻后的操作导航任务中心；结束等待复用既有确认框。视觉稿与组件分析的重复动作由任务 02、03 在各自模块迁出。

接口及后续接入约定见 [能力清单](../capability-map.md#任务状态与恢复接入)。

## 红绿验证

- 真实编辑器的任务中心结束等待测试，初始因缺少中心动作失败；实现后验证取消、刷新、明确确认、返回、重开和保留原记录全部通过。
- 未知组件调用在任务中心核对的测试，初始缺少核对入口失败；迁入后核对不派发、已用额度显示正确、耗尽额度禁止续作，制作区只保留进度及任务中心指引。
- 工程删除受阻导航测试，初始仍直接打开结束确认失败；调整后只定位任务中心，用户从中心结束原等待，再次明确删除。
- 结束等待保存受阻的测试，初始不能区分结束记录补存与原结果恢复；实现 `closurePending` 后只补存同一结束记录，原请求和单次派发保持。

## 已运行验证

使用独立临时工程和动态测试端口，外部图片、聊天与队列返回均为受控夹具。Windows 沙箱回环连接初次返回 `EACCES`，同一授权测试在沙箱外执行。普通测试未启动独立 Codex 环境。

以下八组回归通过 **87/87**：

```text
node --test test/editor/task-recovery.test.js test/editor/generation-recovery-http.test.js test/editor/analysis-closeout.test.js test/editor/component-panel-state.test.js test/editor/planning-scheduling.test.js test/editor/component-scheduling.test.js test/editor/conversation-bindings.test.js test/editor/host-routing.test.js
```

验证包括已知视觉原返回保存失败恢复、分析清单拒绝及原因、服务重启原身份回写、只读历史定位、有界证据、原认证不公开、未知或明确拒绝投递幂等、原预算续作、阶段容量等待、跨页与跨工程隔离、原聊天绑定及晚到返回保护。

组件工作流的以下五个场景分次通过：旧工作流缺失或不兼容阻塞、HTTP 明确提交至原工作流审核入库、原预算队列只领取一次许可、`solid → alpha` 两阶段检查点接续、只读合格背景按已用额度显示余额。对应命令：

```text
node --test --test-name-pattern='旧清单缺失|HTTP认证和可见|面板按原余额|原solid交付|合格背景只读' test/editor/component-generation.test.js
node --test --test-name-pattern='面板按原余额' test/editor/component-generation.test.js
```

追加的只读回归确认反复打开、刷新与原任务定位后工程修订、视觉输入及请求、聊天绑定均保持；追加结束记录补存场景通过。

合入集成分支 `d7cf0f4` 后，复验 `analysis-closeout.test.js`、`task-recovery.test.js`、`component-panel-state.test.js`，**28/28** 通过，工程删除保护导航与顶部工程操作继续兼容。

## 待主代理核对

- 在固定 `http://127.0.0.1:4325/` 验证正常与较小窗口的任务卡、长原因、核对依据、焦点、键盘、滚动及返回。
- 合入任务 02、03 后核对视觉稿及分析区域只读摘要和唯一任务导航，不保留可执行恢复表单。
- 后续 06、07、13 的任务摘要和原结果定位沿上述只读模型接入，不扩展恢复操作位置。

当前证据不包含真实图片质量、真实外部模型效果或真实聊天创建。
