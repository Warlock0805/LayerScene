# 以新工程建立双聊天工作流基线

Status: accepted

实施状态：既有新工程基线已执行，冻结范围内的 8 个工程及 3 份关联备份已处理，新工程创建、文字保存与重开已有实际证据，见[新工程起点实施与验证](../../.scratch/usability-and-integration/task-01-evidence.md)。当前批次执行改造继续保留基线建立后的工程、恢复副本、原始素材、预算及失败记录，不重复执行历史数据处理；独立验收的范围与状态见[实施与验收索引](../../.scratch/workflow-reliability/evidence/08-implementation-acceptance-status.md)。

LayerScene 的画布与双聊天改造采用新工程作为运行及验收基线，旧工程及其备份按已明确授权的实际数据范围删除。这样可集中实现当前工作流，省去旧格式迁移和新旧任务共存的复杂度；代价是删除范围内的工程成果与备份不再作为可恢复的产品数据保留。

删除范围须根据真实工程存储与备份位置核对，执行前停止对应任务派发和写入，使关联连接和请求失效，保留必要的拒绝迟到回写记录。工程承载的已保存风格、组件及制作经验随工程删除；源码、文档、测试夹具、验证证据、工程外原始输入及 Codex 聊天记录不由工程删除授权一并处理。新工程继续保留素材、版本、备份、恢复及预算保护。

本决策调整历史规格中的旧工程升级兼容要求；[ADR-0003](0003-project-and-interface-conversations.md)保留历史设计依据，[ADR-0006](0006-design-and-component-conversations.md)规定新分工。具体改造及验收以[画布工作流与 Codex 接入规格](../../.scratch/usability-and-integration/spec.md)为准；删除结果以实际执行记录为准。
