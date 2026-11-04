# 完整工作流与唯一入口验证

## 范围与基线

代码集成基线：`882ab9fab7442cadd475c2788663104f02268b7a`。已同步产品证据提交 `8c1ac4b6ba300b51ab9bf5953e53d94168fb605c`。任务01–16均已有 `Resolution: completed`；能力归属见[能力映射](../capability-map.md)，U01–U16逐场景证据见[最终验收矩阵](17-final-validation-matrix.md)。

本轮沿已确认的真实编辑器模块 → HTTP服务 → 临时工程／交付文件边界验证。临时服务使用 `listen(0)`；外部聊天／图片返回和浏览器栅格绘制按各专项的受控边界提供。产品服务与浏览器由root统一维护，实际交付和完整备份恢复见[产品浏览器验证](17-product-browser.md)。

## 红绿行为

每项先运行明确的高层失败场景，再做最小修整并运行同一场景：

| 场景／测试文件 | 实际红测 | 绿测结果 |
| --- | --- | --- |
| 原图参考卡／`assets-management.test.js` | 默认说明为页面UUID和完整SHA-256，页面名断言失败 | 默认显示页面名；高级来源仍能核对完整页面、参考标识和SHA-256；原PNG字节保持，零派发 |
| 缺图分析／`continuous-workbench.test.js` | `planning-status`与来源区重复“尚未绑定图片” | 来源区说明主因；状态与进度不重复该原因，开始分析禁用；切页后的实际失败仍显示 |
| 普通文字／同上 | 清单内同名分区标题实际为2，预期1 | 单一标题；卡片与五列表修订、文字归属及保存重开保持 |
| 装配初次读取／同上 | `assembly-pause.disabled`实际false | 读取前四个装配动作禁用；无批次时继续禁用，零装配写请求 |
| 批次候选／`batch-visual-creation.test.js` | 下拉标签为完整候选UUID，未显示版本名称 | 版本／本地时间作标签，高级来源保留完整ID；完整本图界面说明待选并返回总览；唯一实际采用、原批准／剩余额度、保存失败与冷重开断言均保持 |
| 导出焦点／`export-panel.test.js` | 导出完成后原生禁用使焦点落body，`activeElement.id`为空 | 成功与真实工程冲突失败均恢复可见操作；用户主动移焦及关闭后的迟到结果不抢焦；零外部派发 |
| 完整备份焦点／`portable-project.test.js` | 备份完成后焦点落body，`activeElement.id`为空 | 成功与真实文件保存失败均恢复可见操作；主动移焦、返回和迟到结果保持当前界面；零外部派发 |

批量创作、批量分析／制作、组件制作与整体外观范围的checkbox只作局部CSS修整，宽度按控件内容显示，避免全宽输入把名称与选择框分开。该布局由root真实窗口复验，自动化结果不充当CSS视觉证明。

## 受影响回归

[11文件组合日志](17-affected-regression.log)：同一次运行177项通过、0失败、0取消。显式文件：

```text
node --test test/editor/workflow-workspace.test.js test/editor/continuous-workbench.test.js test/editor/assets-management.test.js test/editor/batch-visual-creation.test.js test/editor/export-panel.test.js test/editor/portable-project.test.js test/editor/unified-style-creation.test.js test/editor/batch-component-production.test.js test/editor/scene-visuals.test.js test/editor/scene-redesign.test.js test/editor/scene-assembly.test.js
```

覆盖本轮改动的共同来源、单张／批量设置、规范分析来源冷重开、未提交成员、批次待选与唯一采用、正式模式入口、分层设计关系、原预算与批准、实际装配、原图与文字／布局、任务隔离、完整备份及交付。

[正式完整清单专项日志](17-formal-list-regression.log)：4项通过、0失败。显式文件 `test/editor/style-shared-list-editing.test.js`，核对正式目标实际计划、完整清单新增／合并／修订、普通文字、保存失败与重开、具体合格版本复用、补充核验及迟到保护、原逐件2／3次预算和事务保护。

上述两次运行分别记录，不与01–16的重叠测试累计为全项目数量。既有中止宽跑、分段补验与旧失败保留原事实；本轮没有宣称全仓库测试通过。已有25项共享集成证据、任务14恢复／调度／聊天隔离、任务15引用／中断清理及07／08具体版本保护按[最终验收矩阵](17-final-validation-matrix.md)复用。

七个改动JavaScript模块语法检查、`git diff --check`和能力映射／本轮两份证据的相对文件链接检查均通过。

## root 最终复验边界

已有浏览器证据覆盖常用及1024×768窗口、非空正式清单与批次设置、两页具体版本同步／恢复、真实导出文件字节与SHA、原生完整备份下载→原生选择导入→刷新重开。本轮修改后的参考卡、普通文字标题、缺图／制作前置、checkbox、候选标签／待选返回，以及导出／备份成功焦点，需在合并后的固定tip由root集中复验；U15在此之前保持待复验。

真实外部模型质量、图片工具重叠执行和任意历史版本的全面迁移未在本规格增加验证额度。永久清理的引用／摘要／中断副作用仅在临时工程验证，产品浏览器沿既有证据只预览后取消。

任务17暂不填写Resolution；最终浏览器、双轴审查及任务关闭由root按实际结果记录。
