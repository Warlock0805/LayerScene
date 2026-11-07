# 原版本交付与当前装配状态验证

产品修复：`7b07d42`。实施基线 `9c38477`；交付前已同步集成 `7267cf1`。

## 行为

明确方向替换后的原返回通过审核并交付时，`deliveredVersionId` 对应的原版本作为已保存成果展示。版本须与原 task、request、approval、component、contract、attempt、listDigest 和 interfaceVersionId 全部一致，并具有摘要及工程组件归属。旧 accept-return 候选快照继续保留，其历史审核字段不覆盖有效原版本交付。

任务中心记录显示原成果已保存，摘要的下一步为“查看已保存的原成果”。已交付记录不显示继续或再次审核的指示；进入原任务可查看同一已保存素材 PNG，再返回画布。

批次分别统计素材合格与当前装配：原版本合格时计入合格数量，当前画布没有该实例时仍为待装配，整屏仍等待实际审核。已替换原任务的摘要保留查看原成果，不切换为继续旧批次收尾。该投影只读取原版本事实，原方向的新生成与重试门禁、暂停、未知、预算和历史副本执行权沿原约束处理。

## 红绿回归

公开完整事务使用临时工程、随机端口及受控图片返回：原图开始、唯一许可、原返回保存、单件审核夹具、明确方向替换、原版本交付、保存重开、任务摘要、装配摘要、查看原 PNG、返回画布。

红测先观察到以下独立症状，逐层修复后通过同一公开链路验证：

- 有效原版本交付仍被标为 `awaiting_review`，预期为 `completed`。
- 原版本素材合格数量为 `0`，预期为 `1`；已装配数量继续为 `0`。
- 批次下一步为 `continue_page_closeout`，预期为 `view_result`。
- 已交付记录仍提示“继续审核交付”，进入原任务缺少已保存原版本 PNG 入口。

回归最终核对原 PNG 字节相同、画布实例仍为零、图片请求仍为同一条、原 `deliveredVersionId` 保持。对八项版本来源分别注入错配，任务和装配摘要均拒绝把不匹配版本计为该任务成功成果。

## 必要验证

任务恢复与装配组合 **44/44**：[完整输出](review-fixes-old-version-projection-tests.txt)。

```text
node --test test/editor/task-recovery.test.js test/editor/scene-assembly.test.js
```

具体版本修订及原生恢复核验 **2/2**：[完整输出](review-fixes-old-version-boundary-tests.txt)。

```text
node --test test/editor/component-version-reuse-workflow.test.js test/editor/task-recovery-native.test.js
```

同步 `7267cf1` 后交叠回归 **4/4**：[完整输出](review-fixes-old-version-synced-tests.txt)。覆盖本次原版交付投影、明确暂停的待审候选、在途候选审核收尾和原 owner 过期锁受限恢复。

```text
node --test --test-name-pattern='方向替换的原版合格交付重开|整图方向替换后在途候选|整图替换保留明确暂停|已替换的原候选经completed' test/editor/component-image-coordination.test.js test/editor/task-continuation.test.js
```

正式问题来源：[实际任务中心状态](09-old-version-status-before-fix.ax.txt)、[实际保存重开结果](09-final-reopen-verification.json)、[原版本交付核对](09-teal2-parent-delivery-verification.json)。软件验证使用受控边界和夹具 PNG；正式工程修复后的浏览器展示由主代理在统一产品地址复核。

冻结工作流资源与正式工程数据不属于本次改动。图片调用为零，未重新审核正式 PNG。
