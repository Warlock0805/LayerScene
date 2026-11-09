# 单次透明续作审查修复验证

修复基线：`f3eec390276cda3c4ab4e988e1d813bfd585ddbf`；交付前同步集成报告提交`95721e9b277db1d724cb91fc7a46e00bfeaac441`。对应[双轴初审](review-alpha-single-initial.md)中的Spec P2与Standards P3，修复分支为`codex/upc-alpha-single-review-fix`。

## 交付行为

组件交付复用`assemblyScopeOf`校验得到的完整制作谱系。当前任务或任意祖先方向已替换时，同次合格原PNG继续保存为原请求的独立版本与补缺关联，结束待自动应用状态，当前画布保持。普通任务直接替换与原批次暂停后的合法恢复继续沿各自边界处理。

`component-alpha-single.js`与`component-alpha-intermediate.js`共用`component-history-materials.js`中的历史材料快照函数：遍历workflow、returns和evidence，拒绝链接，收集批准、图片级材料、参考与清单并计算摘要。两条路线的资格、历史代数和预算核验分别保留。该项为审查阶段的行为保持整理，复用公开入口回归验证。

## 公开边界红绿

新增HTTP用例：`根方向替换后单次透明迟到合格保全原版本，恢复批次和冷重开均不自动应用旧方向`。

- Red：114.7秒。完整三代历史后发出唯一alpha，仅替换根direct请求；同次返回审核和完成成功，画布实例从0变成1，独立预期要求画布保持，断言失败。
- Green：150.7秒，1/1通过。核对替换只直接命中根请求、新派发拒绝、同次原返回审核与独立版本保存、原PNG字节、补缺完整谱系、三代任务及材料摘要、唯一预算1、批次恢复和保存冷重开后的画布保全、原请求只投递一次。

测试沿已批准的公开HTTP与应用边界运行，外部图片、审核和委派使用明确受控夹具；临时HTTP服务使用`listen(0)`。沙箱普通运行遇本机连接EACCES后，通过正规审批运行隔离Node/Python测试。真实图片调用0，测试不操作专项运行工程、产品4325服务或独立Codex环境。

## 必要回归

| 公开行为 | 当前适用结果 |
| --- | --- |
| 旧透明续作已审合格中间图审阅、独立批准及历史保全 | 1/1通过，57.9秒 |
| 普通任务直接方向替换后原owner保存审核、原版本入库、人工编辑及保存重开和撤销 | 1/1通过，10.1秒 |
| 单次续作方向替换及未知冷恢复保持唯一attempt和历史6、新1、累计7 | 1/1通过，135.8秒 |
| 单次批准准备保存中断冷恢复、并发唯一身份、保存失败原返回、暂停后合法补缺、普通文字布局和导出重开 | 1/1通过，154.8秒 |

最后两项为同一命令中的两个独立用例，合计2/2通过、总耗时290.9秒。与新增根方向替换用例分开运行，不重复计数。

```text
node --test --test-name-pattern='根方向替换后单次' test/editor/component-alpha-single.test.js
node --test --test-name-pattern='已审合格中间图独立审阅' test/editor/component-alpha-intermediate.test.js
node --test --test-name-pattern='在途旧返回经原owner保存审核' test/editor/component-image-coordination.test.js
node --test --test-name-pattern='公开单次续作|单次批准保存中断' test/editor/component-alpha-single.test.js
```

## 冻结资源与适用范围

四个发布版本均通过`createWorkflowRuntime().requireWorkflowVersion`的完整文件及指纹校验，单次版本仍为`e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f`。本修复对`resources/component-workflow`的差异为空。修改模块与测试的Node语法检查、`git diff --check`通过。

本证据验证受控软件行为；真实宿主、实际透明PNG质量、真实补缺装配与保存导出重开沿07/06的既有条件独立验收。
