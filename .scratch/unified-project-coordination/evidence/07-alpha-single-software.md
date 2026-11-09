# 单次透明续作软件验证

实施基线：`ce9884fad9124166a61ace4c2177a39b90841fe3`。规格与批准：[提案v1](../samples/alpha-interior-preservation/proposal.md)、[原生批准](../samples/alpha-interior-preservation/approval.json)。提案原字节SHA-256为`67ba9e2c4983b3a162a7f300a72103fffaef97c415ec0bcfdc65c20ba1e46372`。

## 交付接口

- 新固定版本：`black-white-pair-ui-assets-2026-11-09-alpha-single`；指纹`e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f`。
- 新应用模块：`src/editor/component-alpha-single.js`；`continuationKind: alpha-single`、批准schema`component-alpha-single-approval-v1`、冻结policy`reviewed-solid-alpha-single-v1`。
- 公开入口：`GET /api/projects/:id/alpha-single`及`POST /proposal`、`/approve`、`/start`。前驱为最近已失败结束的`alpha-intermediate`任务；start沿原editing接入返回`{request,project,dispatchGranted:false}`，图片许可由后续原图级owner取得。
- `singleProposals/singleApprovals`独立保存。proposal的`historicalBudgets`逐段为原direct1、首后继3、上期alpha2，`originalBudget`为6/6，新增direct0/solid0/alpha1、`lineageCallLimit:7`。`solid`记录权威solid的task/attempt/SHA；`snapshot.task/ancestor/root`分别保存上期透明、首后继、原direct材料。
- 完整提示词位于新发布的`scripts/two_stage_workflow.py:ALPHA_SINGLE_PROMPT`。工具参数仅该全文、唯一原solid阶段路径和`transparent_background:true`，隔离包继续采用`component-alpha-task-v1`、fresh none和一次许可。
- 合格补缺记录根`predecessorTaskId`、直接`intermediateTaskId`和完整三代`lineageTaskIds`；原PNG、失败记录与各段预算保持。

## 已确认测试边界

沿规格批准的公开workflow CLI、应用服务/HTTP和UI模块边界。本实施覆盖CLI/HTTP；UI由独立实施者交付。外部图片返回、审核与宿主委派均为受控夹具，文件保存和HTTP事务为普通隔离本地运行，HTTP使用`listen(0)`。实际图片工具调用为0，未操作真实运行工程、产品4325服务或独立Codex环境。

## 红绿证据

| 垂直切片 | 红灯 | 绿灯与最终适用结果 |
| --- | --- | --- |
| 三代权威历史及单次冻结工作流 | 36.8秒，旧核验拒绝第三代契约 | 最终58.4秒，严格全文prompt、唯一solid、alpha1、unknown与暂停恢复、受控失败纯收尾、重复advance无新许可 |
| 独立HTTP范围与批准 | 95.3秒，新路由404 | 首轮99.7秒通过；最终替换/unknown切片125.5秒通过，历史6、新增1、累计7及独立身份核对 |
| 三代输出目录保护 | 55.4秒，嵌入首后继目录未被拒绝 | 修复后纳入上述最终工作流58.4秒绿灯，写文件前拒绝三代任一历史目录的嵌套 |
| 准备保存与合格补缺 | 夹具字段断言修正后沿同一公开链验证 | 最终实体文字/布局及导出补强153.5秒通过，见下述范围 |

初次普通测试的Windows临时原子保存受到沙箱拒绝；按正规`require_escalated`审批运行普通Node/Python测试后继续。未绕过审批或启动沙箱账户管理。夹具字段修正不计为产品缺陷。

最终必要命令：

```text
node --test test/editor/component-alpha-single-workflow.test.js test/editor/component-alpha-single.test.js
node --test --test-name-pattern='单次批准' test/editor/component-alpha-single.test.js
node --test test/editor/component-alpha-isolation.test.js
```

第一组3/3通过，组总耗时274.1秒（文件并行，不能将子项时间相加为总用时）；第二组在同一软件下对其中保存测试补强实体文字、布局、导出后1/1通过153.5秒，属于同一逻辑用例，不叠加计数。既有隔离协议3/3通过0.31秒。

公开应用行为覆盖：三代历史原返回漂移及原批次暂停阻止新增范围；准备认证保存中断503后冷重开沿同批准/request/task/image恢复；并发开始及冷重传只一次投递；跨kind排他及同批准一次消费；首alpha拒绝沿用图级owner；完整最小包与原样参数；保存失败保留原attempt并拒绝新生；暂停后同次受控合格返回原版保存、恢复仅应用该补缺版本；完整谱系补根；三代task及材料原字节保持；已有独立“继续”文字层、位置与尺寸保持；原PNG资产及导出字节一致，保存重新打开保留谱系与预算；已发后方向替换及unknown冷恢复无重生。

四个发布版本通过`createWorkflowRuntime().requireWorkflowVersion`的完整文件/指纹核验；旧三个发布目录相对实施基线没有变化。Node语法、23个Python文件AST及`git -c core.whitespace=cr-at-eol,-blank-at-eof diff ce9884f --check`通过；该检查接受冻结资源沿用的CRLF和文件末尾空行。

## 验证范围

本证据证明受控软件协议与本地事务行为，不证明实际图片质量、真实宿主fresh执行或真实工程整屏装配/导出。原07/06的真实合格PNG、实际补缺与装配、整屏审核及真实保存导出重开由主代理另行取证；本实施不关闭这两项任务。
