# 随附组件工作流

画布与批量工作台随附 `black-white-pair-ui-assets-2026-12-16-optimized/`。43 个文件的总指纹为 `9e301f7217430cae45fb7bd0d6fabca92900859409aeb4506b1ef8eb04c3b0ba`。新任务的图片级委派、恢复、原回执保存、独立透明执行和计量按[精简交接](black-white-pair-ui-assets-2026-12-16-optimized/references/compact-execution.md)执行。交接以本机宿主的独立线程为前提，服务负责绑定及验证，模型与视觉审核由宿主执行。

保留历史版本  `black-white-pair-ui-assets-2026-12-16/`，42 个文件的总指纹为 `20e4716199146cf678f24ba2a8b91d79eb11809efd7379f9614dac0f88dcdbc3`。新确认按连续五次基础设施异常暂停。旧确认沿用冻结规则，明确授权升级的冻结任务通过 `infrastructure-policy.json` 绑定原契约、确认和调用。恢复时只接管租约，不重新派发已预留的调用。

`black-white-pair-ui-assets-2026-10-27/` 是 LayerScene 组件制作使用的固定规则版本，含 `SKILL.md`、`references/*.md` 和 `scripts/*.py` 共 42 个原始文件、655,943 字节。`manifest.json` 保存版本、原始逐文件 SHA-256 与工具自有环境的依赖安装基线。

规则文件集总指纹为 `b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24`，计算方式是按正斜杠相对路径排序逐文件摘要，以无空格 JSON 编码该映射后计算 SHA-256。Python 原执行器仍使用其原生 `runtime_manifest()` 核验任务 `layerscene-runtime.json`，原文件字节及旧契约继续保留。

更新工作流时，交付新的固定版本目录、规则与资源的完整清单、已验证总指纹及兼容性证据。进行中的任务保存原版本和冻结输入；版本无法匹配时停止受影响执行并提示核对。依赖定位与准备入口见[组件制作说明](../../docs/component-generation.md)。

原两次制作后的单次透明续作采用`black-white-pair-ui-assets-2026-11-09-solid-alpha-single/`，仅direct0、solid0、alpha1，谱系上限3。独立发布保留原版本与契约，具体资格、入口和停止保护见[单次透明续作](../../docs/component-solid-alpha-single.md)。
