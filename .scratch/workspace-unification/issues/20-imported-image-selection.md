# 20：导入界面图片选择

**What to build:** 导入界面中的图片可被选择，选择用途与后续编辑能力一致，保留原始文件及原分析来源。

**Status:** needs-info

## 已确认事实

- 批量导入保存原文件和PNG工作副本，并建立原图参考及空页面，没有创建图片实例。
- 主画布的 `page-source-preview` 没有选择事件，样式设为 `pointer-events:none`。点击后仍显示“已选0个对象”，不存在可选对象被锁定或串到其他页面的情况。
- 现有普通图片图层具有选择、移动、缩放、旋转、图层操作和保存能力；原图参考承担创作与分析输入，两者当前保存方式不同。

## 待明确

导入图选择后采用哪种能力：像普通图片图层一样可编辑，或仅选择原图以查看和继续创作分析。已向用户推荐可编辑图层方案；本次尚未收到选择结果，未改变原图保存方式。

## 验证

独立复现命令：

```powershell
node .scratch/workspace-unification/evidence/20-imported-source-selection-repro.mjs
```

使用临时工程及真实界面模块和HTTP服务，实际失败信号为预期“已选1个对象”，当前仍是“已选0个对象”。该脚本用于待修复问题复现，不属于已通过的任务19回归。[复现脚本](../evidence/20-imported-source-selection-repro.mjs)、[失败输出](../evidence/20-imported-source-selection-red.log)。
