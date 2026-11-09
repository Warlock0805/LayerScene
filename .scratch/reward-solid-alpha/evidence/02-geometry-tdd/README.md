# 原 PNG 主体显示框检查器验证

任务：[02 核对原PNG主体显示框](../../issues/02-visible-image-geometry-check.md)。实施基线：`0fe27aa`，独立分支：`codex/reward-geometry-02`。公开验证边界沿用已确认的离线 CLI：`reward-delivery-check.mjs --input <JSON>`；不导入内部函数、不新增测试入口。

所有夹具在独立临时目录构造六阶段快照、正式导出、原 PNG、备份和副本素材，通过真实子进程调用 CLI；运行后删除各自临时夹具。固定目标由任务规格给出，alpha 像素分布由独立字面夹具给出，不从实现结果反推预期。

| 验证片 | 红证据 | 绿证据 |
| --- | --- | --- |
| C02 原画布 2170×725，透明留白和 alpha=127 边缘保留；alpha>=128 主体 `[13,64,2152,664)` 随已登记 placement 映射到固定 200×56 目标 | [01-padding-red.log](01-padding-red.log)：1 失败，原实现比较整图框而拒绝 | [02-padding-green.log](02-padding-green.log)：1 通过 |
| PNG 实际尺寸 2×2，正式版本声称 3×2，所有原字节及摘要仍一致 | [03-dimensions-red.log](03-dimensions-red.log)：1 失败，CLI 错误返回通过 | [04-dimensions-green.log](04-dimensions-green.log)：1 通过，CLI 拒绝尺寸矛盾 |
| C01 alpha>0 外轮廓为完整 4×4，alpha>=128 内缩为 `[1,1,3,3)`；整图 placement 精确覆盖原固定目标 | [06-visible-outline-red.log](06-visible-outline-red.log)：1 失败，仅实心定义拒绝准确外轮廓 | [07-visible-outline-green.log](07-visible-outline-green.log)：1 通过，采用 `alpha>0`，CLI 前后原 PNG 字节一致 |

最终回归命令：

```text
node --test .scratch/workflow-reliability/execution/reward-delivery-check.test.mjs
```

[08-final-green.log](08-final-green.log)：15/15 通过，0 失败、0 取消、0 跳过，退出码 0。包括上述 3 项、C01 微小位移、C02 错误缩放、实际 alpha 主体偏移、全透明图拒绝，以及原 8 项回归。两种固定 alpha 定义均实际解码，至少一个主体映射须精确命中；位移/缩放负例的两种定义均不匹配，1e-8 的偏差也拒绝。匹配只容许机器浮点舍入误差。

原 8 项保留：缺证据不成功、完整合成产物通过、区域外单个 RGBA 像素改变拒绝、独立文字改变拒绝、原 PNG 替换拒绝、副本目录归属错误拒绝、副本编辑改变原工程拒绝、副本缺少蒙层 PNG 拒绝。七层顺序、字体、保存重开、备份摘要、原素材字节及自有副本隔离均沿正式 CLI 原校验保留。

此证据验证离线检查器行为。真实最终奖励 PNG、整屏导出和副本恢复产物仍由实际交付步骤单独核对；本任务不操作产品服务、浏览器或运行时工程，不执行图片调用。
