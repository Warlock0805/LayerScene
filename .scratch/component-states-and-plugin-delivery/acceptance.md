# 组件状态、颜色派生、人工修订与插件分发验收

2026-12-21 · [产品规格](spec.md) · [实施方案](implementation-plan.md) · 版本 `0.1.26`

**19 张工单，17 张完成，2 张待实测。** 本机已有安装已升级，新加载的聊天已核对参数。独立 Windows x64 环境的首装、真实市场切换和回退仍待验证。主聊天仍缓存旧声明，需重开聊天或重启 Codex。4325 原服务可访问，两个连接所涉及的保存和任务状态待确认，未重启。见[本机、画布与聊天验收](evidence/19/host-0.1.26.md)。

## 工单结论

| 工单 | 状态 | 主要结论 |
| --- | --- | --- |
| [01 分层拖动](issues/01-layer-selection-drag.md) | 完成 | 两种分层都保留原选择，验证缩放、取消、撤销和并发冲突。 |
| [02 观察框拖动](issues/02-observation-selection-drag.md) | 完成 | 观察框按原图坐标移动，保留草稿与各入口原保存方式。 |
| [03 实例置灰](issues/03-instance-presentation.md) | 完成 | 逐实例保留灰度、交互及作用层，预览和恢复一致。 |
| [04 单图识别](issues/04-single-image-grayscale.md) | 完成 | 彩灰同款共用基础件，新聊天实测逐实例字段。 |
| [05 系列与跨页复用](issues/05-series-state-reuse.md) | 完成 | 全复用页可编辑共用项，零新增生图仍能还原。 |
| [06 选件与单页交付](issues/06-resource-handoff.md) | 完成 | 随资源交付布局和程序说明，独立重建核对通过。 |
| [07 批量与正式程序包](issues/07-batch-program-delivery.md) | 完成 | 三种画幅重绘与确认预览一致，美术包可继续编辑。 |
| [08 自动派生配色](issues/08-color-variants.md) | 完成 | 验证选源、色差、保护区、透明度和配方复用。 |
| [09 改色区域修正](issues/09-color-mask-edit.md) | 完成 | 验证多区、笔触、软边、缩放、重算和历史恢复。 |
| [10 缺母版时制作](issues/10-automatic-base.md) | 完成 | 受控回执核对母版预算、本机派生及失败隔离。 |
| [11 手修导回](issues/11-manual-revision.md) | 完成 | 保留原件与其他引用，首次手修可从快照恢复。 |
| [12 跨页同步](issues/12-revision-sync.md) | 完成 | 按勾选同步，核对外部改写、中断重传和整次撤销。 |
| [13 后续制作标准](issues/13-preferred-revisions.md) | 完成 | 标准按用途与配色生效，迟到结果保留手修绑定。 |
| [14 母版联动](issues/14-derived-revision-sync.md) | 完成 | 只重算选定变体，独立手修受保护，蒙版失配可核对。 |
| [15 混合制作与续作](issues/15-mixed-workflow.md) | 完成 | 验证四个入口、历史任务恢复及新聊天嵌套参数。 |
| [16 Windows 首装](issues/16-windows-plugin.md) | 待实测 | 已核对市场包和隔离运行。缺独立机器首装、账号隔离、离线画布与重装验证。 |
| [17 本地反馈](issues/17-local-feedback.md) | 完成 | 已核对离线预览、删减、ZIP 内容和失败重试，外部请求为零。 |
| [18 正式版本检查](issues/18-github-release-check.md) | 完成 | 通过隔离 GitHub 响应与临时签名验证查询、验包和拒绝异常候选。 |
| [19 升级与恢复](issues/19-plugin-upgrade-recovery.md) | 待实测 | 模拟交接与恢复通过。缺真实市场切换、回退、新版服务、目标聊天和面板操作验证。 |

## 本机验收包与回归

- 版本提交 `b2667ae6`，本机 ZIP 位于 `E:/LayerScene/.runtime/impl19/evidence/final-0.1.26/LayerScene-0.1.26-win-x64.zip`。共 135,172,643 字节，SHA-256 为 `39630f8e9c3155a5cc4729d882dcdcd02e25bb2816eb70ebba09e0ddd9e12da0`。
- 包内共 958 个文件。独立读取 `release.json`，核对 957 个条目的长度与摘要、24 份工作流、运行依赖、协议、反馈和切换模块。工程能力包含 `instance-grayscale-v1`、`recolor-v1`、`recolor-v2`、`manual-revision-v1`。未检出本机路径残留。同目录保留 `inspection.json` 和 `update-switch.log`。
- **最终版本专项 72 项通过，无跳过。** 升级 13 项，安装包和运行环境 22 项，原有插件、离线参数和批次命令 12 项，使用最终 ZIP 的更新与切换 25 项。
- **中间版本 `953d2162` 联合回归**共 577 项。组合运行通过 563 项、失败 1 项、跳过 13 项。失败发生在 Edge 临时目录清理，Cookies 文件被占用。原用例在新临时目录单独重测通过，合计 564 项有通过记录。跳过项缺组件归档、恢复证据或程序包实物。本机明细位于 `.runtime/impl19/evidence/suite/summary.md`，与最终版本专项分别统计。
- **历史门禁仍有失败。** [01](issues/01-layer-selection-drag.md) 记录文字效果校验、布局默认策略及按钮顺序共四处断言在实施前基线 `fce60875` 复现。[17](issues/17-local-feedback.md) 记录 `7ca2338b` 的 390 × 720 窄窗图版高 359 px，低于 360 px 门槛。
- 仅构建本机验收包。验签使用临时测试密钥，未正式签名、对外发布、调用外部生图或发送反馈。

## Standards

审查基点为 `4d8447c6`。明确涉及项目约定的 3 项和涉及重复逻辑的判断性建议 2 项均已处理。下表和规格审查按不同维度记录，涉及同一修复的项分别保留。

| 分类 | 风险与修复 | 提交及验证 |
| --- | --- | --- |
| 明确 | 漏查 `.creative-batches` 可能让续作失去原冻结规则。按 [ADR 0016](../../docs/adr/0016-bundled-creative-workflows.md) 核对批次范围、版本与指纹。 | `31a3152c`、`3a568660` · [19](issues/19-plugin-upgrade-recovery.md) |
| 明确 | 回退副本把 `/100` 普通文字误当路径移除。按 [ADR 0001](../../docs/adr/0001-editable-ui-text.md) 保留可编辑文字，仅处理路径类字段。 | `31a3152c` · [回退副本重开测试](../../test/editor/plugin-switch.test.js) |
| 明确 | 母版、颜色变体和后续制作标准的适用范围易混淆。补入[领域术语表](../../CONTEXT.md)。 | `5a52f5fb` · [08](issues/08-color-variants.md) |
| 判断性 | 分散判断工程能力可能让读写、升级和回退得出不同结论。共用 `supportsProject` 和发行能力清单。 | `5a52f5fb`、`3a568660` · [11](issues/11-manual-revision.md)、[16](issues/16-windows-plugin.md) |
| 判断性 | 母版同步与普通派生重复构造配方，可能产生不同摘要。共用蒙版校验、配方绑定和版本构造。 | `11d839e7` · [14](issues/14-derived-revision-sync.md) |

## Spec

对照 `4d8447c6` 发现 10 项行为风险。以下修复均已合入 `d94182a2`，对应工单保留回归记录。隔离回归不覆盖独立机器上的真实安装与回退。

| 风险 | 修复及验证 | 提交与工单 |
| --- | --- | --- |
| 跨页同步覆盖磁盘并发修改 | 保存和临替换前核对原摘要，外部改写返回 409，撤销同样受保护。 | `f44105cb` · [12](issues/12-revision-sync.md) |
| 首次手修无恢复点，未知能力可被读写 | 首次写入先备份，登记手修能力，拒绝不支持的格式与能力。 | `5a52f5fb` · [11](issues/11-manual-revision.md) |
| 升级漏查历史批次 | 核对已保存批次身份、范围摘要、原工作流与回执，未知结果阻止切换。 | `31a3152c`、`3a568660` · [19](issues/19-plugin-upgrade-recovery.md) |
| 排队和暂停任务误拦升级 | 规则相符的本地排队和已暂停订阅允许切换，在途或待回执仍延后。 | `31a3152c`、`3a568660` · [19](issues/19-plugin-upgrade-recovery.md) |
| 回退副本遗漏图版 PNG | 复制本地图版布局和图片，重开副本核对分层修订图。 | `31a3152c` · [19](issues/19-plugin-upgrade-recovery.md) |
| 重识别后仍用旧保护区 | 清单文字相同时仍识别保护区和目标色变化，重新生成对应版本。 | `11d839e7` · [08](issues/08-color-variants.md) |
| 跨页误用被退回的变体 | 核对来源请求的审核结论，退回后暂停引用，重新采用可继续。 | `11d839e7` · [10](issues/10-automatic-base.md) |
| 撤销后仍传播制作标准 | 同步历史记录标准范围，撤销时清除、重做时恢复并核对重开结果。 | `f44105cb` · [13](issues/13-preferred-revisions.md) |
| 系列零行页不能编辑共用实例 | 可选共用件、修改状态并校验关联文字，差异清单和批准数保持为零。 | `25b9215b` · [03](issues/03-instance-presentation.md)、[05](issues/05-series-state-reuse.md) |
| 无 PATH 时批次命令不可用 | Windows 使用随包可执行文件及带引号的路径，在中文空格目录和空 PATH 下实测。 | `31a3152c`、`3a568660` · [16](issues/16-windows-plugin.md) |
