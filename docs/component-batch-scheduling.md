# 多图批次与系列调度

工程主协调者在全部源图识别完成后，保留逐图权威清单及原完整确认，将图片归入系列并指定顺序。图片级协调者继续负责本图原逐件请求与唯一账本；父级只保存来源、清单、依赖、复用和原交付索引。

## 既有完整确认接续

`POST /api/projects/:projectId/image-coordination/batch` 接收：

```json
{
  "confirmation": {"path": "完整原v2回执绝对路径", "sha256": "完整原文件SHA256"},
  "members": [{
    "key": "teal2", "pageId": "目标页面ID", "referenceId": "本图参考ID",
    "sourceSha256": "本图原字节SHA256", "listDigest": "工程内当前清单digest",
    "listingPath": "原回执entries内本图component_list_path原值", "revision": 1,
    "series": "teal", "order": 1,
    "dependsOn": [],
    "reuses": [{"sourceKey": "teal", "componentId": "C02", "usage": "本图关闭按钮沿用前图合格原件"}]
  }]
}
```

`members` 须唯一覆盖原回执全部条目；示例只展示一个成员的字段。服务核对完整回执文件与内部指纹、源图原字节、五列权威清单、实际页面及工程清单摘要。`revision` 是外部权威清单修订，只与原回执条目比较；工程全局清单版本另存 `listVersion`。登记不新建分析、批准、生成请求、owner 或图片账本。相同登记幂等；已冻结范围不能通过新批次重复领取。

完整原回执始终保留全部 entries，不拆成单图回执。后续本图准备或首次领取时自动接入原完整确认，沿用已存在且相符的确认。原图片 owner 已领取时保留原绑定，父级不重写其账本。

`reuses` 可表示目标新清单以外的额外复用，如目标只生成 C01，同时复用前图 C02。它只引用一个原生产成员，不追加目标清单行或调用额度。查询返回实际目标页、原版本、素材摘要和路径；复用在领取、实际开始与图片许可边界重新核对原合格PNG字节。已有具体合格素材的画布放置继续使用工程既有素材与装配入口。

## 顺序与实际依赖

同系列按 `order` 串行，前图必须具有确定的 `workflowEnded`。前图确定缺件不自动阻塞整个系列；实际依赖通过 `dependsOn:[{key,componentIds:["C02"]}]` 指定，省略 `componentIds` 表示整图全部合格。`reuses` 自动形成对应原成员的合格依赖。缺件、未知调用、保存失败或未审核候选不能作为依赖已满足的依据。循环依赖、重复系列位置及不存在的原成员会被拒绝。

批次总览设置支持 `imageSchedule:[{itemId,series,order,dependsOn}]`。编辑器在制作总览前提供系列、顺序和额外整图依赖审阅；确认后原关系冻结，后图等待期间不派发其制作请求。逐件 `memberBudgets` 和 `allocations` 保留可选 `phaseCallLimits`，各件原额度及停止条件持续有效。

## 宿主容量与进度

规划、视觉稿与图片制作共同使用最多两个执行位置，领取和许可检查共用串行入口。仅创建请求或排队通知不占用实际位置。已领取的规划名额、已开始图片owner和已消费图片许可保留安全占位；有领取证据的未知调用须先核对，未领取的未知请求不算实际占用。

`GET /api/projects/:projectId/image-coordination/capacity` 返回 `occupied`、`available` 和实际 `intervals`。图片owner以 `execution-start` 为开始、原本图回执为结束；逐次工具调用另列 `image-started` 到原返回保存的区间。视觉稿可在领取后回写 `{operation:"image-started",attemptId,evidence}`，记录真实工具开始。未记录实际开始的许可只显示预留或未知，不作为并发证据。查询和历史记录均不授予调用权。

`GET /api/projects/:projectId/image-coordination/batches` 返回批次摘要及相同容量信息。每图保留原回执、实际owner和状态；总览分别展示 `workflowEnded`、`allQualified`、`qualifiedCount`、`missing`。`actualCalls:null` 表示本地账本不能认证外部工具实际调用数。额度耗尽、局部交付与全部合格分别表达。批次协调关系独立于画布撤销历史，保存重开及重复请求沿用原范围。

## 验证边界

受控HTTP及编辑器测试覆盖完整原确认接续、系列顺序、额外跨图复用、实际依赖缺件隔离、第三图开始受限、设计容量共享、原阶段预算和撤销保全。测试使用独立临时工程与临时端口，不消费真实图片额度；原专项三图四件已沿完整确认取得真实任务执行、原返回审核、画布终态和最终批次证据，见[最终批次核对](../.scratch/unified-project-coordination/evidence/08-original-batch-final.json)。该批次结束且3/4合格，预算缺件与局部交付准确保留；两个图片级任务实际区间重叠，原生图片工具区间不重叠。图级调度验收不外推为后端生图并行，也不要求每件素材都合格才允许批次结束。
