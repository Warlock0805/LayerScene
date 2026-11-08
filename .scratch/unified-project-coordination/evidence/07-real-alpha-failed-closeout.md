# 独立后继真实透明回退与缺件收尾

专项工程为 `dc7daf79-1057-486a-8633-ed49b722933c`，组件为 teal/C01。原新增批准最多3次，实际执行solid一次、alpha两次，已全部返回并保存；未知调用0。两次alpha分别使用真实全新 `fork_turns="none"` 执行者，最小输入、唯一许可、调用边界实际参数、同次完整原对象和PNG、原图片级协调者的真实单件审核均已取证。

## 实际结果

solid原PNG通过中间图审核。两次alpha均因中央实心填充出现大面积错误透明孔洞、原尺寸深浅底明显透底而拒收；没有合格透明C01，没有新增合格版本或补缺装配。原始调用及逐次摘要见[运行审计](successor-runtime/teal-31f05e17/runtime-audit-receipt.json)，终态见[原协调者最终回执](successor-runtime/teal-31f05e17/runtime-final-receipt.json)。

预算耗尽后，纯收尾曾被新alpha执行者门禁错误阻止。最小修复经17项后继/隔离及5项既有边界回归通过，两轴均0项问题，随 `4f26010` 合入并更新同一4325服务。[两轴结论](review-alpha-terminal-final.md)及[受控红绿记录](alpha-terminal-gate/verification.md)分别保留。

更新前工程已保存revision85且与磁盘一致，原返回及素材保留。原owner/run沿同一callback执行纯收尾：advance返回 `dispatchGranted:false`、finished、无work及新许可；原请求failed，图级workflowEnded=true，owner released，missing=C01，实际调用仍3/3。公开[原终态白名单回执](successor-runtime/teal-31f05e17/terminal-public-receipt.json)和[图级结束核对](07-successor-official-image-end.json)只保存状态、公开归属ID和路径摘要，锁及回写凭据不进入公开证据。冻结本地账本的 `actual_calls` 原字段为null、`reserved_calls`为3；实际工具调用3次由逐次原返回与实际参数证据核对，不回写或猜改该原字段。

## 保护与实际浏览器

[父级原字节复核](07-successor-after-terminal-preservation.json)重新核对17份原材料摘要全部一致，前驱task/image/approval原字节不变，四个既有合格PNG保持，原奖励工程SHA仍为 `ec2da40e3a509140906585ff8bac26a5128e82f41997337eeb2dfb81213c422c`。原奖励暂停、未知旧请求和原批准保留。

[真实Chrome流程](07-rea-successor-failed-closeout.json)在实际产品 `http://127.0.0.1:4325/` 验证12个动作及起始步骤全部完成：进入teal和组件制作，原1/1与新增3/3、停止原因准确显示，查看原图级结束回执，返回原画布保留普通文字并保存成功。该记录completeness为complete。[最终画布](07-rea-successor-failed-closeout.png) SHA-256为 `7f24ffffc174bed959fff1ef98f2dd67f37a4ec27a7c2985add9585124aa8ebc`。该流程新增图片调用0；浏览器操作不替代组件原尺寸视觉审核。

原已完成设计请求也只读核对，状态、revision、更新时间及结果摘要均保持，原草稿和页面未改；见[前后基线中的结束记录](02-real-offline-after-baseline.json)。

## 验收边界

| 独立批准 | 实际调用 | 当前结果 |
| --- | ---: | --- |
| 原专项样本最多7次 | 4/7 | 原批次3/4合格，C01历史失败保留 |
| violet独立最多4次 | 1/4 | direct合格即停；历史独立参数文件缺失仍单列 |
| teal/C01后继独立最多3次 | 3/3 | 合格中间图1，两次alpha内容失败，透明合格0，已结束释放 |

三份批准各自有效，未用额度不移用。任务07的真实alpha隔离、失败审核和缺件收尾已实证；“合格后继PNG的独立版本、补缺装配及保存导出重开”仍未满足。因此07与06不填写Resolution。下一步最小方案为[合格中间图独立透明续作提案v1](../samples/alpha-intermediate/proposal.md)，其新增功能和最多2次额度尚待用户决定，当前不执行。
