# 工作流交付核对

2026-11-04。集成分支 `codex/workflow-alignment`，功能集成提交 `aabaf07cc2538a7748eed3068f72972b8c4e1b27`。23项任务全部完成，规格验收见[A01–A15矩阵](20-acceptance-matrix.md)，最终两轴审查与依赖准备修复见[审查记录](final-review-fixes.md)。

## 验证

| 结果 | 适用范围 |
| --- | --- |
| 584/584 | 固定 `13f19f9` 的默认完整回归；原始日志及摘要见[完整回归](final-regressions-validation.md)。 |
| 30/30，合并精确1/1 | 后续当前装配阶段提示；原主工程及最终恢复副本冷重开实测通过，见[真实迁移](20-real-browser-validation.md)。 |
| 78/78，合并6/6 | 两种依赖准备入口共享安装、失败重试、能力独立及直接受影响的组件制作审核恢复链，见[审查修复](final-review-fixes.md)。 |
| 16/16 | 原工作目录中的依赖准备、随附工作流完整性和三个创作入口，耗时3386.1604ms。命令：`node --test test/editor/component-runtime.test.js test/editor/bundled-workflow.test.js test/editor/workflow-workspace.test.js`。 |
| 真实界面及交付 | 原界面3次、追加批量界面2次、组件5件首轮合格；迁移与审查新增图片调用0次。完整记录见对应任务及矩阵。 |

完整回归与后续增量验证分别适用，不将不同版本的结果合称最终版本全套重跑。已接受限制保持：真实缺陷修正效果尚未触发，组件图片工具实际重叠未验证。依赖安装并发使用受控进程边界验证，未执行联网安装。

## 原目录与服务

功能补丁同步到 `E:/LayerScene` 前，89个已有文件摘要均与实施前快照一致。补丁应用后，47个不受功能影响的已有文件仍保持原摘要；其余文件的内容与已验收集成结果一致。原分支 `integration/chat-routing` 和暂存区保持，功能提交完整保存在集成分支。

随附工作流文件以经过验证的原始字节交付。15个本次新增文件在补丁应用后只有换行差异，经逐项核对来源、当前摘要、目标摘要及换行差异后恢复原字节；实际交付目录完整性检查通过。

产品服务在 `http://127.0.0.1:4325/` 从原工作目录启动，使用 `E:/LayerScene/.runtime/editor-projects`。真实首页已确认三个创作起点可见，首页提示可从工程列表打开或新建。截图：`E:/LayerScene/.scratch/worktrees/workflow-browser-evidence/workflow-delivered-home.png`。

隔离验收工程、全部原始素材、独立备份与恢复副本继续保存在 `E:/LayerScene/.runtime/workflow-live-validation`。集成工作区与分支保留，实施代理工作区按流程收尾；原始完整测试日志已纳入证据或保存在引用的独立输出位置。
