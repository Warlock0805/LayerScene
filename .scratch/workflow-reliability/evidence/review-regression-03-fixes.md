# 原请求回写与连接单保存验证

## 完整回归基线与独立复现

主代理完整回归固定 `16cbe57a1324cb866aae33a6101e2ea38b73f303`，产品源码 `f81e181`：1060 项，1056 通过、4 失败、0 取消/跳过，退出 1，日志耗时 794315.5363 ms。原始 [regression-03.log](regression-03.log) 与 [运行元数据](regression-03-run.json) 保持；原日志 SHA256 为 `BF86746E603D01D8D87542BBFB502882E10A6F2FB9C2FC6BBA218F20A056578C`。

画布临时目录 `ENOTEMPTY` 的原异步保存竞争和固定测试版本 `155fe1e` 已单独记录于 [review-canvas-cleanup.md](review-canvas-cleanup.md)，画布整文件 17/17 通过。本次继续处理另外三项，所有独立运行使用正常可审批本机 HTTP 权限、独立临时端口。

| 原完整回归失败 | 正常权限原例独立结果 | 结论与修复边界 |
| --- | --- | --- |
| component-production-workflow：原批次两个成员持续提交；原 envelope 等待未达 | 1/1，退出 0，1942.9239 ms；[记录](review-reg03-component-isolated.log) | 原低层状态未保全，不能断言具体保存错误或负载就是原失败原因。改为读取原批次成员与原请求的实际状态，等待自动接续的真实终点；明确错误立即失败 |
| design-conversation-start：错误身份返回 500，预期 403 | 1/1，退出 0，368.0668 ms；[记录](review-reg03-identity-isolated.log) | 原 full03 的 500 低层原因未保全，不能断言已证实。另以确定性一次 EPERM 证明相同连接单原子保存边界存在脆弱性并修复 |
| workflow-workspace：视觉稿已提交，导航仍为“正在提交”，预期“排队中” | 1 项失败，退出 1，1019.3082 ms；[记录](review-reg03-workspace-isolated.log) | 继续核对原请求保存链，捕获重复登记同请求引用的实际 EPERM；修复不可变引用重复替换，并等待真实工程投影后保留原导航断言 |

组件制作与连接准备两个受影响文件另加只读探针运行，20/20，退出 0，29117.5601 ms；[记录](review-reg03-protocol-probe.log)。探针确实观察到 Windows `project.json` 的 EPERM，经已有同原子 rename 恢复；这不能补证原两项未保全的低层异常。

## 连接单原子保存

在原错误身份用例的 `identity-rejected` 保存步骤注入一次 EPERM；保留原 403、输入、准备状态、无派发和同连接继续断言。原单次替换实现得到 500，1 项失败、退出 1、271.3624 ms；[确定性红灯](review-reg03-identity-atomic-red.log)。注入仅位于内部文件系统边界，原身份验证器仍执行。

`src/editor/manual-binding.js` 使用仓库已有的 Windows 可恢复错误语义：仅对 EPERM/EACCES/EBUSY、存在且可写的原目标文件，以既有 20/40/80/160/200 ms 边界重试同一临时文件的原子 rename。身份核验、返回内容、连接单身份及业务派发不重跑。发生替换错误时，目标不存在、不可写或非文件，以及其他错误仍直接返回原保存失败。

原错误身份用例验证同一个临时文件与同一个目标重试后，仍返回 403，拒绝状态保存，原任务不派发；可信原身份恢复后继续同一任务。新增持续受阻用例验证保存耗尽仍返回 500，保留原单及未绑定状态、不派发；恢复保存后，同一错误返回得到 403，可信原返回才继续一次业务。两项 2/2、退出 0、1111.1222 ms；[绿色记录](review-reg03-identity-atomic-green.log)。

## 草稿原请求引用

仅等待 bridge 视图为 queued 再读页面，仍会遇到工程投影停在 submitting。追加对原记录 `persistenceError` 的检查后，实际得到“请求记录保存失败”，退出 1；[保存失败记录](review-reg03-workspace-persistence-failure.log)。没有将这一错误作为允许状态。

只读文件系统探针捕获实际异常：`pending-drafts.js` 的 `registerRequest` 对 `.pending-drafts/<原草稿>.requests/visual-<原requestId>.json` 再次原子替换时 EPERM，调用来自 `server.js` 的 `saveRequest`。`finish(queued)` 先保存请求及草稿引用，再执行 `onRecordChange`；该引用替换失败阻断后续工程投影。单例退出 1，记录见 [实际保存探针](review-reg03-workspace-storage-probe.log)。探针包裹原文件操作并保留其异常，不修改产品或测试文件。

引用内容本来只有不可变的 `namespace` 与 `requestId`。`registerRequest` 现在先验证原草稿的工程、草稿身份及派发资格，再读取原目标，严格比较完整引用内容；一致则复用。内容改变、额外字段、JSON 损坏或错误工程归属明确拒绝并保留原文件。新引用仍先写临时文件再原子发布，原持久顺序保持。

新增确定性回归让首次引用原子写入成功、后续任何替换均抛 EPERM；同引用的后续状态和工程重开都不触发替换，原业务只派发一次。另验证不同 requestId、错误 namespace、额外字段、损坏 JSON 及错误工程归属仍拒绝。该用例与实际截图导航 2/2，退出 0，1341.0293 ms；[引用与导航记录](review-reg03-reference-green.log)。

## 自动接续与页面投影终点

两成员用例不再只在 300 次 10 ms 的 envelope 检查中等待。它通过原 `continuous-state` 核对同 batch、member、requestId，检查 dispatchError、批次 lastError 及 failed/unknown 状态；这些明确失败立即报告。原 bridge 请求保存完成、状态 queued、协调聊天一致、没有 persistenceError 才返回原 envelope；15 秒上限与已有编辑器状态等待边界一致。超时会报告原批次、成员、原请求与最后实际状态。没有调用 advance、重派或创建替代请求。

截图视觉用例通过原 session 读取同 requestId，通过原 editor token 读取工程中该请求的投影到 queued，再驱动既有页面轮询。原“排队中”、原图摘要、实际引用路径、查看原图提示及 claim-dispatch 许可断言保持；错误状态和 persistenceError 不作为可接受终点。

## 最终受影响验证

源码与测试固定版本：`d54f9d3f598c5c3791dab86e276a4a0231ef0b05`。提交前已合入主代理资料版本 `6e2887c`；产品变动仅为上述两个保存边界，测试新增两项。

```powershell
node --test --test-force-exit test/editor/component-production-workflow.test.js test/editor/design-conversation-start.test.js test/editor/workflow-workspace.test.js test/editor/manual-binding.test.js test/editor/pending-drafts.test.js
```

结果 **83/83，退出 0，31267.8553 ms，0 fail/cancelled/skipped**；[完整原始记录](review-reg03-affected-final.log)。该运行中的源码与测试内容与固定提交相同。原批准、范围审阅、身份拒绝、保存失败及不重派断言均保留。本次没有运行新完整套件；最终双轴复核和完整回归由主代理在合入固定版本后记录。
