# 单次透明续作与根批次真实验收

专项工程 `dc7daf79-1057-486a-8633-ed49b722933c`，主聊天 `01a1b40e-a7d4-7b20-9b74-a8a631366c26`，固定产品地址 `http://127.0.0.1:4325/`。本期已批准的唯一alpha实际1/1、合格1/1、unknown0，图片级owner已释放。合格原PNG经完整三代前驱谱系补齐根C01，并完成原批次装配、独立文字、整屏审核、导出及真实产品进程冷重开。

## 批准、执行与质量

- [冻结提案v1](../samples/alpha-interior-preservation/proposal.md)及[原生批准](../samples/alpha-interior-preservation/approval.json)绑定新增最多1次alpha，历史6与新增1、累计上限7分开核对。旧失败、契约、批准、预算和回执保持；不转移其他样本额度。
- 新固定工作流 `black-white-pair-ui-assets-2026-11-09-alpha-single` 指纹 `e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f`。软件及真实入口先通过[冻结软件门禁](07-alpha-single-software-gate.json)、[原生准备核对](07-alpha-single-native-preflight.json)和[真实按钮核对](07-alpha-single-browser-preflight-verification.json)，再执行唯一图片。
- 图片级协调者 `/root/runtime_teal_single_image` 的唯一执行期及全新 `fork_turns="none"` 执行者 `/root/runtime_teal_single_image/single_alpha_executor`，使用唯一solid、最小完整冻结包、唯一许可和同次原返回。[原生隔离及工具核对](07-alpha-single-native-image-verification.json)记录实际原生执行调用 `call_c9b96e12019a44f496a54bda00be2aaa`；工具未提供vendor responseId，该值保持null，不把执行编排callId充作vendor标识。
- 请求 `87431072-8b60-42cf-8d5a-0e5ac4671f08`、task `84cafd94-a417-4dd6-bddc-f22ecf5aa755`、图片协调 `eed547b7-3ec6-417b-9c08-a0de2dbaf9e4`、attempt `12eab4a2e5224721b4f376fb9684ed91`。实际只有1次，无重试；task applied、请求completed、workflowEnded=true、allQualified=true、owner released。
- 原PNG为2172×724，SHA-256 `f44d785bcce563f6be51b85be40fb6659fdd90d47696d2b8da5e21c63b2e694d`。工具原图、完整返回解码、候选、组件版本、导出原素材和工程备份逐字节一致。独立版本 `3b29625d-ff19-489e-aa08-e5656a7cab48`，补缺 `d3181224-ac26-4192-9948-633315b1ff1a`。
- 实际原尺寸深浅底四个1086×724检查块确认实心内面、边框及高光连续。原图查看中的近白RGB像素仅alpha1至3，实际叠加未形成可见白边；没有通过修改PNG修复质量。[边缘独立核对](07-alpha-single-edge-verification.json)、[原像素审核](alpha-single-runtime/teal-eed547b7/edge-review-native-pixels.json)及[最终回执](alpha-single-runtime/teal-eed547b7/runtime-final-receipt.json)保留实际结论。
- [运行独立核对](07-alpha-single-runtime-verification.json)逐项核验48份被引用原文件、27份公开JSON、原生隔离和唯一真实调用。前几轮失败继续保留，未因本次成功回写成历史合格。

## 根批次补缺与软件修复

合格版本和完整补缺已持久保存后，原根批次仍仅读取原失败direct任务，实际显示合格1/2、缺C01；[缺口记录](07-alpha-single-assembly-gap.json)及[首次浏览器记录](07-alpha-single-browser-assembly-first.json)保留该真实失败，等待合格2/2超时，尚未点击采用布局。

全新实施者按TDD修复根批次读取、当前制作卡片及明确装配路径，原失败任务不添加绑定或改变预算。四组实际RED→GREEN及13类谱系/批准异常、暂停/方向替换/原PNG漂移保护，见[51项软件验证](07-alpha-single-assembly-software.md)。实现 `84d5558f` 由独立整合者合入 `65053f41`。

[初审](review-alpha-single-assembly-initial.md)为Spec0、Standards硬违例0及判断性P3重复检查1。单一全新实施者 `6b906306` 提取本文件内批准边界，48项相关验证通过，独立合入 `1ff51266`；[全新两轴复核](review-alpha-single-assembly-final.md)均0。两组测试有重叠，不相加。[真实保存快照预检](07-alpha-single-assembly-resolution-preflight.json)确认四任务谱系可读取本次唯一版本。

## 真实浏览器、装配与持久化

以下为真实Chrome操作固定4325产品的证据，使用独立临时浏览器配置；不是内置浏览器点击或新的Codex宿主重开证明。真实宿主接入、空闲唤起、切换视图及宿主重开的既有适用证据仍由[验收矩阵](06-acceptance-matrix.md)分别记录。

| 验收 | 实际结果 | 证据 |
| --- | --- | --- |
| 升级前保存 | revision106，唯一打开专项已保存，内存与磁盘一致 | [浏览器保存](07-alpha-single-browser-assembly-upgrade-save.json)、[服务保存核对](07-alpha-single-assembly-upgrade-saved-service.json) |
| 原批次显式装配 | 原计划 `c1ab67aa58a725e6e391a07db4dc3051f28fe6973db6ddad94b54d6feecdea7f` 沿用完整原PNG，只调整新实例显示框；新建独立T002“继续”，旧C02/T001/T003保持 | [冻结布局计划](07-alpha-single-assembly-plan.json)、[实际采用及同操作重放](07-alpha-single-browser-assembly-adopt.json)、[采用后状态](07-alpha-single-assembly-adopted.json) |
| 当前范围与原失败 | 根批次2/2合格、缺件为空、文字3/3关联；当前C01卡片qualified、error:null，根task仍budget_exhausted/requestStatus failed | [真实制作投影](07-alpha-single-current-production-verification.json)、[最终装配核对](07-alpha-single-assembly-final-verification.json) |
| 整屏实际审核 | 对照640×480原图和100%画布，当前透明背景及最终字体视觉仍待调整，记录revise；单件合格保持 | [实际整屏审核](07-alpha-single-browser-layout-review.json) |
| 真实导出 | 导出 `66233285-dbb1-4e27-9d3d-3d9f9dbc8290`，6份清单文件摘要匹配，2图片、3独立文字、640×480预览及完整可编辑工程备份549文件 | [导出流程](07-alpha-single-browser-export.json)、[独立导出核对](07-alpha-single-export-verification.json) |
| 真实产品进程冷重开 | 原PID25020退出，同一已审代码1ff51266由PID52896在同一4325重开；全新Chrome会话恢复revision108、组件2/2、文字3/3、谱系上限7及revise，返回画布保存 | [重开前保存](07-alpha-single-before-cold-reopen-saved-service.json)、[服务记录](../execution/service-20261109-140743.json)、[实际重开流程](07-alpha-single-browser-reopen.json)、[最终保存](07-alpha-single-final-saved-service.json) |
| 重复收尾 | 两次实际采用同一计划均200，仅保存一个operation，页面始终5层；不重复创建图片或文字 | [浏览器记录独立核对](07-alpha-single-browser-final-verification.json)、[最终装配核对](07-alpha-single-assembly-final-verification.json) |

五个最终浏览器场景共51个完成步骤（含5个起始步骤，即46个显式动作），completeness全部complete、page-error0。浏览器证据核对两次apply、一次review及prepare/finish export成功回执；不重放操作或图片调用。完整预览已实际查看；原PNG作为原素材导出，整屏预览为浏览器独立合成。

## 原成果保护与预算

[最终原成果保护](07-alpha-single-final-preservation.json)核对三代原失败task/image及31份历史调用材料、三份旧冻结发布、10个既有对象、4份原版本元数据、奖励工程及原两份未提交修改字节保持。[完整备份逐件核对](07-alpha-single-backup-files-verification.json)验证549份文件的解码字节、摘要和长度，并与现有原文件逐件比对；5个版本及5份合格档案一致。当前新发布的固定指纹保持，新增实例及独立文字仅属于专项范围。最终工程revision108、editorDirty=false，磁盘与内存一致；根新图片和三代谱系在导出与完整备份中可追溯。

各独立批准实际调用：原三图4/7、violet1/4、首后继3/3、上期透明续作2/2、本期单次1/1，共11次；本根谱系为1+3+2+1=7/7。旧ledger actual_calls:null保持，实际消耗由原许可和同次返回独立核对，不回填旧字段。原样本及violet剩余额度不跨范围转移，奖励预算保持独立。

本期运行证据与摘要JSON采用Git原字节属性，避免Windows检出换行转换破坏冻结摘要；[暂存字节核对](07-alpha-single-evidence-bytes-verification.json)确认84份既有及新增证据与原文件一致。两份原文件的CRLF在Git归档中按实际原字节保全，原文件和原声明摘要均未重写。

## 验收结论与限制

本次真实合格新版本、完整根补缺、独立文字与装配、整屏审核、幂等、导出及产品进程冷重开正向链已通过。原16项中的正向缺项及上期追加8项中的正向要求，由已批准最新续作及上述完整链映射覆盖；旧样本13/16、6/8和质量失败事实继续作为各自已结束范围的历史记录，不把旧失败或原请求改成成功。

A07允许素材合格与整屏待调整并存，本次整屏不是最终视觉定稿。原violet调用边界独立参数缺失仍为历史审计限制，不代表本期原生参数或同次返回缺失。原图片级区间重叠不外推为后端图片工具同时运行。暂停、未知、保存中断及方向替换的适用故障边界由所列公开受控验证支持，不把它们描述为本期实际发生的图片故障。

原“奖励确认弹窗”仍独立待续，暂停、未知旧请求及原批准额度保持。当前真实链路已具备任务07/06的正向证据；最终任务关闭由文档同步及集成终审确认，不以本报告替代关闭规则。
