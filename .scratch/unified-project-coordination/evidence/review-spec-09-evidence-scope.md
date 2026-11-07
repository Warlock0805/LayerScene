# 方向替换真实证据适用范围

## 规格判断

权威规格 `spec.md:142` 要求“已发出的调用继续按原 attempt 接收并保存在旧版本”；A13（`:179`）要求“已发出调用返回原版本，独立项继续”。任务 `issues/09-direction-replacement.md:7、17` 要求已发出调用继续接收、保存并审核到原 attempt 与原版本。上述正文没有限定替换必须发生在 `image_gen` 工具尚未返回期间。

因此，实际图片调用已经发生、工具已返回、原 attempt 尚未 `accept-return` 的业务在途窗口，符合本项原返回保全的验收对象。单纯预留或领取不能代替实际图片调用；本次具有真实原生工具起止证据，不属于该情形。

`evidence/06-acceptance-matrix.md:42、62` 的“真实图片工具在途时提交替换”是旧验收快照中更严格的证据计划，不能替代或扩大唯一权威规格。可据现有证据修订矩阵的适用结论，并明确实际窗口；无需为满足该额外时间窗口新增图片调用。

## 本次时间与结果

| 事件 | UTC 时间及证据 |
| --- | --- |
| teal2 原图片工具开始 | 06:56:50.061；`teal2-runtime/native-tool-timing.json`，attempt `86900a4868ca469f8f66cd9b73085f06` |
| teal2 原图片工具结束 | 06:57:06.199；同一原生工具记录 |
| 明确替换登记 | 06:58:35.936；`09-teal2-parent-delivery-verification.json:55-99`，原 attempt 对应 `affected.inFlight=true`，新方向 `budgetGranted=false` |
| teal2 原返回接受 | 06:58:39.134；`teal2-runtime/teal2-accept-return-01765435-b617-4c9b-b0da-956c8e58fe6d.response.json`，`application.status=saved_pending_review` |
| amber 独立返回接受 | 06:59:32.211；`amber-runtime/09-saved-pending-review-summary.json`，仍为原 owner、原 attempt，候选待审核 |
| teal2 原审核与交付 | `teal2-runtime/completion-summary.json` 记录 review pass、1 次真实调用、原 version `866bddd1-aa11-4bf8-b5ba-e55159d6076b`；`09-teal2-parent-delivery-verification.json:24-50` 绑定同次原对象与 PNG，当前页面实例数为 0，owner 已释放 |

本次证明：真实调用后的原业务在途返回，在方向替换后仍由原执行关系接收、审核并入原版本；新方向未获得预算，当前画布未被旧结果装配。amber 在替换后继续完成原返回保存，证明独立任务的保存链没有被替换阻断。

本次不证明：替换发生在图片工具等待期间、替换后的新图片调用或图片工具并发。amber 原工具于 06:56:45.951 已结束；两次图片工具没有重叠。`09-before-real-replacement.json` 采集于 06:53:01.749，早于真实图片调用，仅作前置状态快照，不能单独证明替换时刻的工具状态。

## 最小剩余条件

1. 保留并修复 `review-spec.md` 已记录的相关正确性问题，完成修复版本的独立公开边界回归；本补充不撤销原三项发现。
2. 以保存重开或等效冷读取的实际证据核对：替换记录及受影响范围仍在、原 version/attempt/PNG 摘要不变、当前页面及人工编辑保持、独立 amber 原任务继续可处理、新方向仍需独立范围与预算确认。已有适用证据可直接引用，不需重新生图。
3. 在任务09与矩阵中逐项登记浏览器草稿/独立备选/明确替换、原返回交付及持久结果的真实覆盖；未在本次真实链上发生的派发竞争、direct/solid/alpha后续门禁和额度隔离继续标明其受控公开测试依据。完整任务是否关闭以其全部验收项及修复复核为准。

真实工具 pending 期间替换可保留为额外稳健性场景，不作为本轮正式规格额外前置条件。本补充只读核对既有证据，没有修改产品、运行数据或服务。
