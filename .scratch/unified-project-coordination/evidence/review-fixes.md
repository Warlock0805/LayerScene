# 工程执行容量与原候选恢复验证

实施基线：`efb46c086121d567cfbe7f05afdd179d54454590`。范围对应主工作区的 `review-standards.md` 一项与 `review-spec.md` 三项，其中历史副本容量为两轴共有发现。

产品修复提交：`becf91d`。已同步集成证据提交 `b099ab3`，同步合并提交为 `0102719`；`efb46c0..b099ab3` 的产品代码、测试和工作流资源没有差异。

## 产品行为

- 宿主容量按当前执行归属统计图片级任务、组件在途许可、规划和整体视觉稿。独立副本保留原 owner、原许可、原素材和历史账本；其历史快照不增加真实占用。副本新页面取得独立批准后的调用正常占位。
- 明确方向替换在原宿主派发串行边界内保存，随后由应用服务复用图级收尾，核对全部原成员。在途、未知、保存阻塞或待审原候选继续保留；已无可执行旧成员时形成原回执并释放容量，排队任务沿原许可检查继续。重复替换保持同一回执。明确暂停的待审候选保留原 owner 与审核状态。
- 历史图片的工程归属不支持当前副本执行时，收尾保持历史。副本保存方向决定不重写原工程文件。
- 已替换范围的已保存原候选可在真实 completed、原认证、同 owner/runId、原 attempt、候选摘要和锁状态均核验通过后，取得候选审核所需的受限接续。原 owner 沿原 callback 使用本次 `recovery_operation_id` 调用既有官方 `resume`；核对本身保持锁字节，恢复保留 owner/runId。该范围的后续生成和重试仍由方向门禁停止。
- 原候选通过审核后按原版本入库，图级回执和容量随实际交付更新；未替换任务的有效审核后合法下一阶段仍使用原 `advance` 唯一许可。明确暂停、缺失或身份不符的锁、未知调用、原额度和冻结规则保持各自原约束。

## 红绿证据

回归从公开 HTTP 入口驱动独立临时工程和随机端口，以受控外部执行回执及夹具 PNG 验证保存协议；实际图片调用为 0。

1. `独立历史副本保留原任务且不重复占用宿主实际容量`：基线实际占用 `2`，预期 `1`，断言失败；修复后保留副本 `inFlight:true`，原任务结束时占用归零。新增原工程文件时间保护，先观察副本替换重写原文件，再验证归属保护。
2. `整图替换在尚无调用许可时完成原图收尾并释放实际容量`：基线 `receipt.workflowEnded` 为 `undefined`，预期 `true`；修复后无许可成员形成准确缺件回执，实际区间结束、容量释放且重复幂等。
3. `整图替换保留明确暂停的已保存候选和原owner直到完成审核`：加入即时收尾后先观察待审候选被提前形成缺件回执；原审核保护后候选、暂停、owner 与实际占用保持。
4. `已替换的原候选经completed核对恢复过期原锁并审核到原版本，旧范围继续冻结`：基线 `resumeGranted:false`，预期 `true`；修复后覆盖冷重开、本次挑战、官方恢复、原锁身份、审核、旧版本入库、当前画布保护、终态幂等和图级容量释放。

原始审查复现来源为主工作区只读脚本 `review-spec-capacity.test.mjs`、`review-spec-replaced-candidate.test.mjs`；正式回归使用仓库相对模块与夹具路径，位于 `test/editor/component-image-coordination.test.js`、`test/editor/task-continuation.test.js` 和 `test/editor/visual-drafts.test.js`。

## 验证

恢复与视觉稿组合 **47/47** 通过：[完整输出](review-fixes-recovery-visual-tests.txt)。

```text
node --test test/editor/task-continuation.test.js test/editor/visual-drafts.test.js
```

图片协调、共享容量与历史副本组合 **51/51** 通过：[完整输出](review-fixes-capacity-coordination-tests.txt)。两组必要回归共 **98/98**。

```text
node --test test/editor/component-image-coordination.test.js test/editor/planning-scheduling.test.js test/editor/portable-project.test.js
```

该组同时核对替换与派发竞争、同图顺序、跨图依赖、真实未知安全占位、direct/solid/alpha 原返回保存审核、替换后的旧重试冻结、暂停候选、原工程文件时间保护、独立副本新批准、保存重开和导出。

受控验证包含未替换候选恢复后的合法 solid 许可、原 owner 单次继续、真实未知阻塞、明确暂停、旧挑战、锁缺失及身份冲突、原认证缺失、视图返回和人工编辑保护。整体视觉稿验证包含副本新页面独立批准、历史许可排除和原返回保存。

同步 `b099ab3` 后三项审查公开完整链路 **3/3** 通过：[完整输出](review-fixes-synced-tests.txt)。

```text
node --test --test-name-pattern='独立历史副本保留原任务|整图替换在尚无调用许可|已替换的原候选经completed' test/editor/component-image-coordination.test.js test/editor/task-continuation.test.js
```

冻结工作流资源的版本和指纹继续沿任务原记录使用，本次资源目录没有文件差异。真实宿主重开、实际视觉质量和正式工程操作由主代理的专项证据另行记录。

`git diff --check` 通过。工作树为 `E:/LayerScene/.scratch/worktrees/upc-review-fix`，分支为 `codex/upc-review-fix`；交付由主代理指定的整合者完成。
