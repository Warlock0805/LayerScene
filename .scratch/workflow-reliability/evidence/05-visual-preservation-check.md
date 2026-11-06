# 整体视觉稿保留审核与矩形组合验证

日期：2026-11-06。固定应用与测试版本：`da37fbb192bae0cac46eacc80dbf076b41657ded`；包含视觉保留实现 `4c870ef`、批量及历史审核修复 `6c28026`，已合入集成版本 `cfc897e`。

## 制作前冻结

整体视觉稿的每份新输入保存 `preservation.schemaVersion=1`，分别冻结布局、普通文字、数值、蒙层、美术和变化区域六项规则。源图文件、摘要、尺寸、原页面快照与摘要、已有图层及目标版本、已有图片图层的原素材摘要随输入冻结；修改规则或来源须重新保存并审阅对应范围。

准确矩形沿用已有 `detailTarget.kind=region` 和原图像素坐标。矩形以外的内容由原图承担；文字描述或整图创作没有可靠矩形时，状态为 `actual-review-required` 或 `layers-and-review`，保留要求仍须独立实际对照。它们不构成整图重绘会精确保留文字或蒙层的承诺。

单项和批量设置通过同一创作输入传递六项规则。批量设置保留本图源身份，不能因发现依赖缺口增加成员、调用上限或转移额度。

## 实际逐项审核

新候选标记 `reviewRequired=true`。生成返回中的审核字段不作为视觉采用依据。独立审核请求为：

```text
POST /api/projects/{projectId}/review-visual
{
  candidateId,
  inputDigest,
  candidateSha256: effective.sha256 或原始 sha256,
  actor: "user",
  reviewer: "独立实际查看者",
  observationMethod: "actual-image-comparison",
  items: {
    layout, text, values, overlay, artwork, changeArea:
      { status: "pass" | "failed" | "uncertain", evidence }
  }
}
```

每项均须有实际观察依据，失败优先于待核对，全部通过才形成 `preservationReview.status=pass`。审核绑定原输入及实际采用图片摘要；矩形候选须先组合，再审核组合图。历史候选可以继续查看，新增采用同样需要实际逐项审核。

未审核、失败或待核对的候选不能进入普通视觉选择、重新设计采用、同风格页面采用及其后续确认、保存风格、正式风格定稿、代表方向采用、分析输入或原图层放置。已经选择后重新判为失败，也不能通过新的风格引用或原图放置再次应用。历史显示和原文件保留。

任务中心对审核状态的投影由任务 04 接入同一 `candidate.preservationReview`，独立于这里的统一采用门禁。

## 真实矩形组合与素材归属

1. `prepare-visual-composition` 冻结原图、原始候选、矩形、输入和页面版本，返回已有 `renderPagePreview` 可绘制的快照及摘要。
2. 浏览器使用原图作底图，把完整候选限制在冻结矩形内绘制，生成真实 PNG。
3. `finish-visual-composition` 核对快照、页面版本、原图与候选摘要和尺寸，保存独立 `composite-<snapshotDigest>.png`。
4. `candidate.file/sha256/rawResultSha256` 继续指向原始返回；组合记录保存在 `candidate.effective`，包含组合文件、摘要、原图及原始候选摘要、矩形和快照摘要。
5. `visual-images`、采用后的分析参考、保存风格、放入画布的完整源图及实际导出使用组合结果。`visual-original-images` 单独读取原始返回。

服务核验冻结关系和文件身份；实际像素性质通过真实浏览器验证。逐项视觉审核不由生成器自报代替，也不因文件写入成功而自动通过。

## 公开与真实浏览器验证

```text
node --test test/editor/visual-drafts.test.js test/editor/scene-redesign.test.js test/editor/saved-styles.test.js test/editor/export-browser.test.js test/editor/batch-visual-creation.test.js test/editor/batch-visual-overview.test.js test/editor/task-recovery.test.js test/editor/style-shared-list-editing.test.js test/editor/portable-project.test.js test/editor/style-versions.test.js test/editor/style-pages.test.js test/editor/complete-interface-delivery.test.js
```

结果：**157 / 157 通过**，失败、跳过、取消均为 0，退出码 0，耗时 `44324.2985ms`。完整结果见[最终回归日志](05-visual-final-regression.log)。

| 行为 | 可核对结果 |
| --- | --- |
| 生成回写附带自报通过、采用时仅有笼统确认 | 不形成独立审核，采用被拒绝 |
| 蒙层审核失败或待核对 | 原记录保存，采用被拒绝 |
| 已选择候选被重新判失败 | 保存风格和原图放置被拒绝；相应已保存风格不可作为新创作依据 |
| 原数值图层在等待期间变化 | 原调用领取被拒绝，没有实际领取记录，原额度保持 |
| 保留规则修订 | 输入摘要变化，旧批准不能确认新输入 |
| 组合准备后页面变化 | 原快照提交被拒绝，已有编辑保持 |
| 故意改变全部外围的确定性候选 | 真实浏览器组合只改变中心矩形，外围全部 RGBA 保持原图 |
| UI、分析、风格、画布和导出 | 使用同一组合结果的摘要及字节；实际导出像素与组合一致 |
| 原始返回 | 原始 PNG 和完整 JSON 均逐字节保持，摘要保持 |
| 保存、批量、正式风格与备份恢复 | 对应公开回归通过 |

矩形浏览器样本为 `4 × 4` 的已知 PNG，原图为暗蓝色、候选为红色，变化矩形为 `x=1,y=1,width=2,height=2`。四个内部像素为 `[255,0,0,255]`，外围不透明像素保持 `[0,0,128,255]`，原透明像素保持透明。另一个真实浏览器样本继续验证分层画布中“领取100”独立文字、原背景与压暗蒙层的保留；两者分别证明对应入口。

全部外部聊天和图片返回使用确定性协议替身，本次真实图片生成调用为 0。受控账本保留同一个已领取测试 attempt；组合、审核、采用和导出不增加 attempt、成员或上限。

## 实际验收边界

以上证明六项规则冻结、审核门禁、精确矩形组合及同一结果的下游使用，不证明真实模型整图重绘已保留蒙层、文字或数值。完整截图换风格的实际生成质量仍须在新批准样本上单独对照；旧代表稿保留其失败结论。R05 继续保留开放验收状态。

- [组件制作范围验证](05-production-scope-check.md)
- [分层画布像素证据](05-pixel-preservation.md)
