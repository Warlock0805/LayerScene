# 批量候选待选与统一采用验证

基线：`93e758bf8e967e663df0abe44e9b8bccd648105a`。工作树：`E:/LayerScene/.scratch/worktrees/unification-12-adoption`，分支：`codex/unification-12-adoption`。

## 采用范围与操作位置

- 批量总览保留“一次明确选用所选候选”，这是本批冻结范围的实际采用操作。
- 从批次查看本图时，继续使用完整 `visual-drafts` 候选比较、原输入恢复和原批准剩余额度内修订界面。数量范围显示对应批次，明确选择保存本图待选草稿并返回原总览；此步骤不调用 `select-visual` 或批量采用，不创建分析、批准或图片请求。
- `open({results:true,range:{kind:'batch',batchId,reviewId,itemId,approvalId},onCandidateDraft,onReturn})` 显式传入数量范围及原批准身份。批次回调重新读取真实批次状态，核对工程、批次、冻结总览和候选归属后保存待选。
- 总览待选草稿按工程／批次／冻结总览保存；候选界面的输入、比较与修订草稿另按工程／页面／批次／总览／图项隔离。单项创作继续使用原草稿和实际采用动作。
- 原批准控制可修订候选与剩余额度；冻结范围中的保存需求和新增批准不可执行，设置变更回原总览审阅。完整比较、恢复、修订与来源保护保留。
- 成功待选后返回并聚焦可见批次返回动作；待选草稿保存受阻时保留候选界面，并在原会话仍当前时恢复可见重试动作焦点。迟到结果不抢回已切换的批次或焦点。

## 红绿与行为证据

真实编辑器模块 → 真实 HTTP → 临时工程服务。仅外部 Codex／图片返回及浏览器存储故障使用受控边界；服务使用 `listen(0)`，没有真实图片调用、聊天创建或产品服务启动。

1. 修改前，从批次进入本图候选后点击 `visual-select` 会实际采用且停留在单项面板，不能满足“待选并返回原总览”；对应高层测试失败。修改后先设置待选并返回，两个成员的实际选择仍为空，批准数、请求数和分析数保持；总览一次采用两图，保存重开、独立参考来源和完整备份保持。
2. 实际将临时 `project.json` 路径置为目录，阻断总览采用保存。界面显示失败，未发布选择，待选候选保留；恢复存储、返回原总览后仍为同一冻结 review，明确采用成功。
3. 在真实禁用焦点语义 `nativeFocus:true` 下，待选草稿保存失败原先退回 body；修复后恢复 `visual-select`。成功返回聚焦 `batch-visual-back`。
4. 批次候选的范围字段原先显示 `single`，新增断言失败；修复后显示原批次。待选读取等待期间切到另一批次，同名成员不接收原批候选，原批其他待选冷重开保留，批准、请求和分析数保持。

最终关键验证：

```text
node --test --test-name-pattern="批量受控返回保持候选|批次候选待选迟到|选用整屏视觉稿只保存选择" test/editor/batch-visual-creation.test.js test/editor/workflow-workspace.test.js
```

结果：3/3 通过。日志：[真实界面与 HTTP](12-batch-adoption-ui-http-green.log)。普通单项仍实际采用，查看与选用不自动分析；明确开始分析才创建对应请求。

此前同轮联合执行 `batch-visual-creation.test.js`、`batch-visual-overview.test.js`、`workflow-workspace.test.js` 的相关用例通过。`visual-drafts.test.js` 中六个轻 DOM 场景遇到缺少 `parentElement` 的既存辅助问题，固定基线单例可复现同样错误。临时读取任务 10 固定 tip `1fc4c1d733ad0c2666b738b8c207316529c4e4d9` 的 `test-support/visual-page.js`，运行整个 `visual-drafts.test.js`：23/23 通过，随后恢复辅助文件；本提交不包含任务 10 的重复改动。日志：[视觉稿辅助兼容验证](12-batch-adoption-visual-helper-green.log)。

JavaScript 语法检查与 `git -c core.whitespace=cr-at-eol diff --check` 通过。

## 实际产品观察

受控候选备份由真实 `/backup` HTTP 契约导出，文件位于共享输出目录 `12-controlled-batch-candidates-backup.json`。包含本轮临时工程的两图、已保存候选与尚未采用的原冻结总览；不是手写存档，不包含真实用户材料。主代理已从顶部恢复为独立副本，可在固定 `http://127.0.0.1:4325/` 验证本图比较／待选／返回总览／一次采用和实际布局、焦点、滚动。

2026-11-04，主代理在固定4325、稳定集成 `4475894`，沿顶部真实恢复备份为独立副本“批量创作 · 恢复副本”。从唯一创作入口选择两图批次，分别打开完整候选界面，数量范围锁定原批次；候选原图显示“当前未采用”，按钮明确为“设为本图待选候选并返回总览”。两次待选后各页面仍为“视觉稿待选择”，每次返回聚焦 `batch-visual-back`。

在总览一次明确选用后，两项均显示“已采用，可供后续分析”，页面进度同时转为“可分析组件”；没有开始分析或新图片请求。常用1280×720和较小1024×768可滚动访问，Escape返回唯一创作导航。[待选界面](screenshots/12-batch-candidate-draft-1024.png)、[统一采用结果](screenshots/12-batch-candidates-adopted-normal.png)。原生成图片来自受控HTTP返回，浏览器本次只操作本地待选与采用，不证明真实模型质量。

最终共享候选、10模式与焦点组合31项通过，见[集成记录](batch-adoption-integration.md)。
