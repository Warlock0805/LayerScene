# 20：导入界面图片选择

**What to build:** 导入界面的原图支持从画布和图层列表选择，并作为普通图片图层移动、缩放及旋转，保留原始文件与原分析来源。

**Status:** ready-for-agent

**Resolution:** completed

## 验收条件

- [x] 已有导入页面直接点击画布原图，或点击左侧原图条目，即可选择对应图片。
- [x] 首次选择建立独立图片实例，沿普通画布操作移动、缩放、旋转及撤销恢复，不复制重复图层。
- [x] 原图与原始文件、导入身份、分析来源及其他页面保持；普通图片实例不自动获得组件制作合格状态。
- [x] 保存重开保留布局和具体素材版本，旧页面不要求重新导入。
- [x] 来源过期、文件准备失败时不发布半成品图层，保留预览与原数据。
- [x] 真实界面及相关回归完成，未增加外部模型或图片调用。

## Comments

- 2026-11-05：用户明确采用普通图片图层的选择、移动、缩放及旋转能力，并保留原始文件。原图此前只有无点击事件的预览且禁用指针事件；现已接入受来源摘要和页面状态保护的首次选择路径。77项相关回归全部通过，固定4325独立工程验证拖动、属性修改与保存重开。[验证证据](../evidence/20-imported-source-layer.md)。

## 验证

独立复现命令：

```powershell
node .scratch/workspace-unification/evidence/20-imported-source-selection-repro.mjs
```

该脚本在原实现失败于“已选0个对象”，修复后同一脚本通过。[复现脚本](../evidence/20-imported-source-selection-repro.mjs)、[原失败输出](../evidence/20-imported-source-selection-red.log)、[通过输出](../evidence/20-imported-source-selection-green.log)。
