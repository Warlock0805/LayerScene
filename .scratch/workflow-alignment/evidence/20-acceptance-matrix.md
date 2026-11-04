# 工作流与组件自动化验收证据矩阵

2026-11-04。规格正文及本次验收口径以 [spec.md](../spec.md#验收矩阵) 为准；下表复用前置任务已完成且仍适用的证据。迁移初始版本为 `34e14e4`，旧备份兼容与导入就绪版本为 `e97ae3b`，本次补充验证见 [工程迁移检查](20-portable-project-validation.md)。真实图片质量、真实宿主执行、受控外部返回和页面脚本测试分别按各记录的边界解释。

| 验收 | 已适用证据与可核对结论 | 最终集成核对 |
| --- | --- | --- |
| A01 从首页开始制作 | [01/02实际页面](01-02-browser-validation.md)：三个起点、工程操作、逐步输入与返回、草稿及缩放保持。 | [真实迁移](20-real-browser-validation.md)已覆盖独立副本打开、历史定位、编辑保存与返回、重新导出。 |
| A02 最少必要输入 | [04/07真实创作](04-07-real-visual-validation.md)、[10复用确认](10-component-reuse-validation.md)、[23真实总览](23-real-browser-validation.md)：需求、参考、成员/路线/总额一次审阅，操作自动形成依据；失败阻止调用由公开业务检查覆盖。 | 本次历史请求恢复入口先拒绝副本执行；未新增批准或调用。 |
| A03 截图修改与文字创作 | [04/07](04-07-real-visual-validation.md)、[05/06](05-06-real-detail-validation.md)、[22真实批量](22-real-browser-validation.md)：两种创作实际原图及完整返回、保留或改变风格/布局，多参考用途与局部范围进入冻结输入。 | 最终真实主备份511/511文件摘要通过，13个持久部分与备份相等，原文件、候选及历史输入保全。 |
| A04 局部修改和版本选择 | [02版本保护](02-interface-version-ownership.md)、[05/06真实操作](05-06-real-detail-validation.md)：圈选、独立图层、明确采用、旧输入恢复、外围保留及迟到归属。 | 本次恢复保持原页面及界面版本，查看不产生图片请求。 |
| A05 保存及复用风格 | [08跨工程页面](08-browser-validation.md)、[19真实控制](19-real-browser-validation.md)：保存风格、主动取得、图片及说明、本工程固定选用版本3。 | 新增无原素材库的副工程独立迁移冷重开检查，经验图片原字节可用；正式风格迁移沿用原公开业务检查。 |
| A06 直接分析及清单确认 | [09真实分析](09-real-analysis-validation.md)、[23真实两来源](23-real-browser-validation.md)：实际看图、源标注、修订、普通文字、明确具体合格版本与成员。 | 独立副本分析恢复保留冻结原页面及版本，不接管原分析请求。 |
| A07 自动制作与真实审核 | [03/10真实五件](03-10-real-component-validation.md)、[12审核修正](12-review-driven-repair-validation.md)、[18真实经验](18-real-browser-validation.md)：真实首轮五件合格、完整返回和透明审核，修正/停止由受控失败业务检查覆盖。 | 按用户已接受口径通过；真实缺陷修正效果尚未触发，不追加图片制造失败。 |
| A08 分层装配与素材交付 | [13完整交付](13-component-assembly-delivery.md)、[23两页实际交付](23-real-browser-validation.md)：四件原版PNG、两条可编辑文字、独立布局审核、qualified原字节交付、保存重开。 | [真实暖木完整装配及副本再次交付](20-real-browser-validation.md)通过，当前页面与清单摘要相符，4原版PNG和2文字保全；原目录不可用由公开业务检查覆盖。 |
| A09 多界面任务 | [14真实调度](14-real-scheduling-validation.md)、[15组件调度](15-component-scheduling-validation.md)：视觉与分析实际执行区间、组件跨界面完整流程及同系列/共享上限/排队检查。 | 按用户已接受口径通过；组件图片工具实际重叠未验证，不追加图片补证。 |
| A10 在途任务与已有成果 | [02版本归属](02-interface-version-ownership.md)、[16真实恢复](16-real-browser-validation.md)、[23受控批次](23-batch-component-validation.md)：旧清单迟到保护、独立绑定、单项失败隔离与编辑保留。 | 本次原请求回写在副本显式409拦截；历史任务/批准和聊天来源保留。 |
| A11 中断和恢复 | [16真实定位](16-real-browser-validation.md)、[17升级兼容](17-workflow-upgrade-compatibility.md)、[22原未知请求核对](22-real-browser-validation.md)：原任务、剩余额度、未知结果、去重与冻结输入保持。 | 新增独立副本恢复页身份、原聊天及状态检查；恢复保持只读历史执行边界。 |
| A12 工作流随工具交付 | [03随附版本](03-bundled-component-workflow.md)、[17历史升级](17-workflow-upgrade-compatibility.md)、[09真实规则分析](09-real-analysis-validation.md)：随附版本定位、依赖、摘要核对和旧任务契约保护。 | 新备份排除两类本机互斥锁；旧有效单字节marker严格核验后只保存在惰性历史，再备份核验原依赖并保持qualified，不恢复执行资格。原规则与审核档案保全，未修改随附规则包。 |
| A13 制作经验 | [18真实正常依据](18-real-browser-validation.md)、[19真实控制与跨工程](19-real-browser-validation.md)、[18通用身份](18-general-experience-identity-validation.md)：正常制作验证、范围匹配、待验证排除、禁用/启用/回退和在途快照。 | 新增本地owner重建与当前工程来源图链接，原来源/历史验证/固定选用状态保持；未执行额外实验。 |
| A14 原工程与整体流程 | [01/02页面](01-02-browser-validation.md)、[13完整交付](13-component-assembly-delivery.md)、[20迁移](20-portable-project-validation.md)：原工程保存、备份和独立副本的公开业务保护。 | [真实工程及三个起点至交付](20-real-browser-validation.md)通过；旧有效备份连续两次迁移仍有5份合格档案，副本编辑不影响原工程。当前装配阶段提示已在原工程及副本真实核对通过。 |
| A15 批量图片工作流 | [21真实导入](21-real-browser-validation.md)、[22真实转换及选用](22-real-browser-validation.md)、[23真实两来源及交付](23-real-browser-validation.md)：多选/目录、多格式、单图覆盖、两次总览、独立状态、原字节和具体版本交付。 | [真实完整备份](20-real-browser-validation.md)保留批次和单项持久事实；固定13f19f9完整回归584/584通过，后续阶段提示修复独立验证。 |

原3次界面图、2次批量界面图和5次组件真实调用已有完整记录；已合格成员余量不用于补充实验。票20自动化没有访问真实运行目录、创建聊天或调用图片工具。固定13f19f9完整测试及适用版本见[最终回归](final-regressions-validation.md)。
