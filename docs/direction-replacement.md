# 方向替换与原结果保全

工程主聊天与编辑器任务中心共用方向替换接口。明确替换只改变原范围后续派发；图片调用、剩余额度、原批准、单件审核和原返回仍沿既有逐件账本。

## 提交和范围

`POST /api/projects/:projectId/direction-replacements`：

```json
{
  "operationId": "replace-plate-20261107",
  "intent": "replace",
  "confirmed": true,
  "requirements": "底板采用蓝色金属，替换原底板方向",
  "targets": [{"requestId": "实际原制作请求ID"}]
}
```

目标支持原 `requestId`、`imageCoordinationId` 或 `pageId`，可附加 `interfaceVersionId`、`componentIds` 缩小范围。多个字段同时提供时取交集。整图目标包含尚未建立请求的原批准成员。页面目标覆盖所指定页面内的原批准和请求；只替换某个版本时应同时指定原版本。目标为空或不匹配时返回 409，保留当前业务状态，须先核对真实目标。

实际跨图 `dependsOn` 和 `reuses` 传播到依赖范围；系列顺序本身不意味着素材方向发生变化。未受影响成员继续沿原请求执行。

首次响应包含 `replacement`、当前 `project` 和 `dispatchGranted:false`。替换记录持久保存要求、原目标、实际受影响的请求、图片任务、批次、版本、组件、批准、原额度和当时 attempt；`newDirection.budgetGranted:false` 表示新方向仍须沿对应工作区核对变化范围与预算。同一 `operationId` 和相同内容重试幂等，返回 `replayed:true`；不同内容拒绝覆盖。

`GET /api/projects/:projectId/direction-replacements` 返回持久记录及 `dispatchGranted:false`。查询、恢复和替换记录均不产生可消费图片许可。

## 派发和返回

替换与图片实际许可共用宿主串行入口。替换生效后，受影响旧范围不能再领取图片级执行权、实际开始、新的 `advance`、`image-started`、`resume` 或 `requeue-timeout`；direct、solid、alpha 及其合法重试共用该门禁。整体视觉稿的 `claim-dispatch` 与 `image-started` 同样停止。

已发出调用继续使用原 owner、runId、callback、attempt 和冻结保存路径。原 `accept-return`、`return-blocked`、`commit-reviewed`、`reject-reviewed`、`inspect` 与完成回写继续适用。隔离 alpha 保留其原任务包、短回执、同次完整对象和 PNG 校验。原候选完成审核及入库后，图级回执才记录准确合格数与缺件。

原候选已完整保存而原锁过期时，一次继续先取得真实原 owner 已结束的核对证据，再由同一 owner 使用官方恢复，权限仅限原候选审核与旧版本归档。恢复不解除替换门禁或明确暂停，不授予新的图片调用。已知没有在途调用、待保存返回或待审核候选的旧图片可完成收尾并释放容量；独立备份内的历史执行引用不占用原宿主执行槽位。

合格旧素材保存原 `generation.requestId/attemptId/interfaceVersionId/approvalId`，不会自动放入当前画布，也不会形成当前人工对象的新候选。替换前已经应用的素材继续保留。普通画布撤销、刷新、保存重开不会撤销派发门禁。旧已用调用与剩余额度持续保留，新方向按实际批准另行执行。

## 工作区入口

两个工作区均可进入“任务中心 → 创作方向”，填写要求并选择原任务。“未提交草稿”和“独立备选”保存在当前浏览器对应工程、页面的草稿中；可返回画布后继续查看，原业务继续。只有选择“替换旧方向”、核对具体原任务并勾选确认后，点击“提交方向替换”才写入工程门禁。新方向的实际制作沿原工作区的范围与预算确认入口提交。

## 真实在途验收

1. 在隔离专项工程沿原 `advance` 取得一次直接许可，以原 `image-started` 记录实际工具开始；保存其原请求、owner、attempt 与冻结路径。
2. 图片调用在途时，以实际原请求 ID 提交上述替换。查询受影响记录，核对独立系列仍可按原批准继续。
3. 同次工具返回沿原路径保全并展示；原 owner 继续 `accept-return`、真实单件审核及完成回写。alpha 继续原隔离短回执接收。
4. 核对原素材字节、原版本归属、当前人工画布保持，以及旧范围下一次 `advance` 不授予调用。保存重开，再核对同一替换记录。

此流程使用原批准中的该次调用；替换本身不增加预算。若只领取许可但尚未实际开始，替换会阻止后续开始，应保留原预留并核对，不能把它报告为已发出图片调用。

受控测试使用临时工程、临时端口和受控外部图片返回。真实宿主、浏览器及实际图片调用证据另行记录。
