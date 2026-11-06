# LayerScene 执行调度依据

核对日期：2026-11-06。以下为现有代码及随附工作流的静态事实，宿主实际执行容量与新分工链路另行验证。

## 协调与派发

- `src/editor/planning-scheduling.js` 的临时执行协议覆盖组件分析、整体视觉稿与风格页分析；`src/bridge/queue-transport.js` 要求协调聊天派发无历史临时执行者，保留原请求、工程、页面、版本和目标聊天身份。
- 整套规划及普通对象编辑尚未使用上述执行名额协议。`src/editor/server.js` 的新请求仍按工程规划与逐界面编辑角色路由。
- 组件工作流具有父任务、图片级协调者及隔离 alpha 执行者。当前桥协议明确强制每次 alpha 使用全新执行者；全部组件任务统一由工程组件制作聊天派发是目标设计，尚不属于当前已验证运行行为。

## 容量与依赖

- 规划执行池按宿主最多两个名额，并核对执行者报告的实际可用容量；同工程、同 `pageId` 串行，未知任务保留占位。
- 组件图片池由本服务全部工程共享两个位置；同组件及同源图系列串行，未知图片调用保留占位。
- 组件 `series` 当前取源图 SHA-256；它描述同源图关系，不代表已经实现任意素材系列的依赖分析。
- 两个容量池使用不同记录。图片调用结束与完整素材审核交付完成是不同阶段，不能依据静态数字推断宿主的真实总并发。

## 持久任务与身份

分析保存冻结参考、规则版本、输入摘要、清单及观察；制作保存原批准、分配额度、调用许可、候选、操作回执及恢复依据；装配保存具体版本、布局方案、对象快照与整屏审核。

这些记录可支持新的临时执行者核对并接手适用工作。原任务的聊天归属与回写认证继续有效，恢复不会自行重投或授予新的图片许可。新聊天分工须保持原请求、预算、未知结果与迟到编辑保护。

## 代码定位

- 规划任务类型及名额：`src/editor/planning-scheduling.js`。
- 临时执行者与组件隔离契约：`src/bridge/queue-transport.js`。
- 组件容量、恢复及系列归属：`src/editor/component-generation.js`。
- 当前角色路由：`src/editor/server.js`。
- 当前绑定结构与排他规则：`src/editor/conversation-bindings.js`。
- 布局冻结与整屏审核：`src/editor/scene-assembly.js`。
- 随附执行职责：`resources/component-workflow/black-white-pair-ui-assets-2026-10-27/references/subagent-isolation.md`。

## 批次预算交互

随附工作流允许一次确认整批范围、路线与预算。工具可以在开始前计算逐件分配，用户只需一次审阅；确认摘要仍须包含逐件和合计上限。当前批量入口接收统一逐件上限及覆盖项，再计算总额，尚未提供仅输入总额后自动分配的入口。

新增制作成员至少分配一次调用；透明前景每件最多六次，单图每件最多四次；逐件分配必须完整覆盖批准成员并与总上限一致。复用、已完成和已有批准成员保留原记录，新增额度与原分配分别展示。

当前服务按冻结的逐件上限分配预算，未用额度不自动转移。执行中跨件调配会改变已有契约，需要单独确定新政策；未知调用、预留与旧任务记录继续保留。

依据：`src/editor/batch-component-production.js`、`src/editor/reference-planning.js`、`src/editor/component-generation.js`、`docs/component-generation.md`，以及随附 `SKILL.md` 与 `references/transparent-first-workflow.md`。
