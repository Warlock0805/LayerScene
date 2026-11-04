# 14：多界面生成与分析调度

**What to build:** 创作者可同时推进不同界面的视觉生成和组件分析，清楚看到各自提交、排队、实际开始和结果状态；等待期间仍可切换界面继续操作。

**Blocked by:** [04：截图与文字创作的风格、布局控制](04-style-layout-creation.md)；[09：直接分析图片与修订组件清单](09-component-analysis-editing.md)

**Status:** ready-for-agent

**Resolution:** completed

- [x] 允许不同界面分别提交生成或分析任务；独立任务根据实际容量执行，容量或依赖受限时明确显示排队及原因。
- [x] 已提交、排队、实际开始、进行中、完成及失败有可核对的状态与时间依据，排队回执不能显示为正在执行或完成。
- [x] 不同界面的生成、分析具有真实执行时间重叠证据；验证覆盖同类和不同阶段任务，不能仅以多个提交成功证明并发。
- [x] 规划请求仍归工程规划聊天，同界面版本延续持续身份；调度与既定聊天分工保持一致，不静默改为另一套聊天归属。
- [x] 用户在任务进行中可切换界面、修改其他内容并查看进度，草稿和画布状态保留，返回结果准确归属原版本。
- [x] 重复点击或回写不会重复创建相同任务，异常和受限状态可返回处理；当前服务的真实容量不足时如实记录未通过项。
- [x] 公开业务检查验证排队、归属、去重及迟到处理；真实页面与宿主执行记录共同证明可操作性、聊天归属和执行重叠。

规格覆盖：[工作流与组件自动化](../spec.md)；用户故事 3、7、8、55、56、57、58、64；验收 A09、A10。

执行及证据要求遵循[任务约定](../README.md#任务约定)。

## Comments

### 2026-11-03：执行调度契约与受控验证

已实现原工程规划聊天协调临时执行者的 `planning-execution-v1` 协议；视觉与分析共享宿主实际执行名额，预留、实际开始、结束分别记录，未知结果继续占用名额。视觉请求的准备与在途互斥按页面隔离。原聊天、持续界面及版本身份保持冻结，编辑其他界面期间进度自动刷新并保留草稿。

运行协议及真实验收步骤见[调度文档](../../../docs/planning-scheduling.md)，确定性检查见[受控调度证据](../evidence/14-controlled-scheduling.md)。真实同类与异阶段工作重叠及真实页面链路尚待主代理统一验收；当前不填写完成结论。

相关检查合计95项通过：`node --test test/editor/planning-scheduling.test.js test/editor/host-routing.test.js test/editor/visual-drafts.test.js test/editor/analysis-closeout.test.js test/editor/workflow-workspace.test.js test/message-roundtrip.test.js test/bridge-resume.test.js`。普通测试仅使用临时本机HTTP服务，Windows受限连接通过批准路径运行；未触发产品服务、真实聊天或图片调用。

合入05、06、08后，相关交叉检查83项通过：`node --test test/editor/planning-scheduling.test.js test/editor/scoped-references.test.js test/editor/visual-drafts.test.js test/editor/saved-styles.test.js test/editor/codex-editing.test.js test/editor/host-routing.test.js`。实际参考用途、细节目标和风格输入与调度契约同时保留。

合入组件确认与批量规格基线 `e76d1a5` 后，`planning-scheduling`、`continuous-reuse`、`continuous-creation`、`reference-planning` 共40项中39项通过；14的6项、组件确认及复用与参考分析检查全部通过。`continuous-creation` 的“最后成员完成的自动方案保留先前成员的人工移动”在临时工程保存时报告 `EPERM`，隔离复现相同。主代理确认该保存问题已有基线 `78f7b0d` 上的独立复现记录，任务13继续负责实际装配路径；本票保留本轮失败事实，不扩大重复诊断或标为通过。

2026-11-03：真实同类分析重叠93.984秒、局部图片修改与补充分析重叠17.324秒；在途分析期间其他页实例编辑保持；原聊天/版本归属、排队时间、加载保护及拒绝结果提示通过。证据见[真实调度验收](../evidence/14-real-scheduling-validation.md)。
