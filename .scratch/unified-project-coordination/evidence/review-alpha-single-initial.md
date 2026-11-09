# 单次透明续作的双轴初审

固定范围：`git diff ce9884fad9124166a61ace4c2177a39b90841fe3...f3eec390276cda3c4ab4e988e1d813bfd585ddbf`。两引用已解析、差异非空，63文件；新冻结发布资源的版本复制属于已批准范围。来源后端 `290e6314`、UI `31e9808c`，独立合并 `4db71833`、`f3eec390`。原三发布版本全字节保持，新版本指纹 `e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f`。

最初两个专用reviewer角色因其默认模型不受当前账号支持而启动失败，未形成审查结论。随后使用可用默认执行者的两个全新上下文，分别完成以下独立审查；没有变更模型配置、产品或图片预算。

## Standards

审查者 `/root/alpha_single_standards_review_supported`。文档标准硬性违例0项；判断性建议1项，最严重P3。

**[P3] 可能的Duplicated Code：复用历史材料快照逻辑。** `src/editor/component-alpha-single.js:21` 的 `materialFiles` 与 `component-alpha-intermediate.js:21` 完全相同，包括workflow/returns/evidence遍历、链接拒绝、批准及图片级材料收集和摘要计算。后续增加必须保全的材料或修正路径校验时，两条路线需要同步修改，容易产生不同的历史漂移检测范围。建议仅提取共用快照函数，资格与预算仍分别保留。这是维护性判断，未发现当前行为失败；冻结发布资源复制符合版本保护要求，不属于本项。

## Spec

审查者 `/root/alpha_single_spec_review_supported`。缺失或部分实现0项、范围扩大0项、看似实现但行为错误1项，最严重P2。

**[P2] 祖先方向替换后，单次续作迟到合格结果仍自动入画布。** 规格要求“已发出的返回继续按原版本保全，暂停或替换保护下延后自动画布应用”。`src/editor/component-generation.js:630` 只检查当前新task，`direction-replacement.js:11` 只直接匹配请求/批准，未追溯祖先。

独立临时HTTP夹具建立三代历史；单次alpha已开始后只替换根direct请求，同次受控合格返回审核200/delivered、complete200，但画布实例0→1、新task产生binding。该独立场景120.1秒，普通Node/Python及临时端口，真实图片调用0；未改产品或正式运行工程。应沿完整前驱链检查替换，原PNG和版本照常保全，同时阻止旧方向自动应用及恢复应用。原有只替换当前新task的unknown测试不覆盖该祖先场景。

## 修复与门禁

两项均交给同一位全新实施者 `/root/alpha_single_review_fix`，独立工作树和分支，P2按公开边界红绿回归，P3作最小共享函数提取。完成独立整合与两轴复核前不将软件门禁记为通过，不执行已批准的唯一真实alpha。

现有核心3/3、实体文字/布局及PNG导出补强1/1、旧隔离3/3、UI新15与旧30按[软件证据](07-alpha-single-software.md)和[UI证据](07-alpha-single-ui.md)各自适用范围复用；组有重叠，不累加为唯一测试总数。真实样本仍0/1，07/06最终交付继续等待真实合格补缺与组合证据。
