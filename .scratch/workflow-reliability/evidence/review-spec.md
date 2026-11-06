# Spec 审查

比较：`863ce39110b387085d74b5477f60066445d4ed71...d3d498a3b2414c7a0603d964e7af54c315f79e2b`。仅审查规格符合性。

1. **[P2] 新批量组件任务丢失覆盖与保留审阅，仍能标成整页合格。** 规格 `spec.md:86`：“开始前说明完整界面或部分成员……布局、普通文字与数值、蒙层和美术保留分别冻结”；R05 要求“保留失败或缺少必要成员时保持相应未通过状态”。正式批量组件入口通过 `public/editor/reference-planning.js:359` 保存本图设置时遗漏 `productionReview`，`src/editor/batch-component-production.js:75` 的白名单与 `:111` 的执行输入也不承接该字段。`src/editor/production-scope.js:6` 允许缺省，而新增门禁 `src/editor/scene-assembly.js:114、190` 仅在字段存在时生效。因此新批量任务也走历史兼容豁免，未审阅覆盖和保留项便可合格。只读最小运行已确认 `preservation.status=unreviewed` 的装配在记录 pass 后返回 `status=complete`。建议贯通批量设置、摘要和执行输入，并将新批次缺少审阅作为未通过，历史记录单独表达兼容状态。

2. **[P2] 已采用的矩形组合图无法从原导入批次继续分析。** 规格 `spec.md:87`：“优先复用独立文字、蒙层和已有图层组合能力，将适合精确保留的内容放在生成变化范围之外”。新增 `src/editor/visual-drafts.js:187–191` 把组合结果作为分析参考，原始摘要仍留在 `candidate.sha256`；但 `src/editor/batch-component-production.js:31` 继续要求参考摘要等于原始摘要。组合实际改变字节后，`mode=selected` 的原导入批次分析必然被判来源变化，无法沿该入口继续组件制作。只读调用实际 `analyze` 已复现 `status=blocked` 与“选用结果的候选、实际参考或版本已变化”。建议该消费者统一使用 `visualArtifact(candidate)` 校验实际采用图片，并覆盖组合后的导入批次分析回归；`current-pages` 分支不受此检查影响。

未发现可确认的范围扩张。R01/R02 的真实双职责零生图、R06 新批准样本及真实质量、R07 实际比较、R08 最终同步仍属开放验收；受控自动化结果不证明这些条件已满足。上述最小运行使用内存状态及保存替身，仅确认代码分支，未操作产品工程或真实宿主。
