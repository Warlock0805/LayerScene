# 集成验证汇总

日期：2026-11-11。分支：`codex/open-tasks-integration-20261110`。本轮源码整合节点7587df69，产品核心补修26265ae2、插件补修57da6bcc。本记录依据实际日志及专项证据整理：84节点完整1461项、a5dd节点完整1468项及后续各专项分别适用，不把历史全套作为当前源码全套。

## 冻结完整回归

权威结果：[full-regression-result.json](full-regression-result.json)；启动清单：[full-regression-start.json](full-regression-start.json)；完整日志：[full-regression.log](full-regression.log)；执行入口：[full-regression.mjs](full-regression.mjs)。

| 项目 | 实际结果 |
| --- | --- |
| 测试文件 | 121 个，完整路径见启动及结果 JSON |
| 执行参数 | `node --test --test-concurrency=4 --test-reporter=tap`，附上述文件清单 |
| 开始时间 | 2026-11-10 08:35:22.870 UTC（北京时间 16:35:22.870） |
| 结束时间 | 2026-11-10 09:05:29.621 UTC（北京时间 17:05:29.621） |
| 实际耗时 | 1,806,751 毫秒，约 30 分 7 秒 |
| 结果 | **1461 通过，0 失败、0 取消、0 跳过、0 todo；退出码 0** |
| TAP 日志 | 顶层序号 `1..1402`，含子测试后的总计为 `# tests 1461` |

启动提交为 `84ebed1ae4d072db9deee620b64424d0344c2da1`，结束 HEAD 为 `2d9971ee679a85de9269ae42898229829f701b6f`，因此 `headUnchanged: false`。两提交之间仅有 `merge-validation.md` 的三行文档补充。执行入口对受跟踪的 `src`、`public`、`plugins`、`resources`、`test` 与 `package.json` 计算文件摘要；运行前后均为 **496 个文件**，摘要一致，`sourceUnchanged: true`。

```text
源码清单及内容 SHA-256：
e91d32140ee5d6ce864a98b111d63fdc68a29247ef1fa5d62bb196812678be60

完整日志 SHA-256：
c4f8726a28362ab57787da9d449c5cba6b55c69f28f85fafa522d156256c7c2e
```

日志文件已重新核对摘要，匹配结果 JSON。日志尾部的通过、失败、取消、跳过及 todo 计数均与结果 JSON 一致。本轮完整回归的实际总数为 **1461**；历史材料中的 **1471** 属于其他运行记录，不替换或累计到本轮结果。

## 专项与审查整理验证

[合并及定向验证](merge-validation.md)逐票保留交付 tip、合并 SHA、测试或产物检查。各专项属于相应提交和范围，未累加为本轮完整回归。

- 草稿准备规则整理前后各 **98/98 通过**；JavaScript 语法及差异检查通过。整理合入后 `pending-drafts.test.js` **31/31 通过**，详见[整理验证证据](review-fix-evidence.md)和合并记录。
- Spec 原审查的两组精确定向测试分别 **34/34**、**6/6 通过**。增量审查仅做静态复核，没有新增运行结果，详见[Spec 审查](review-spec.md)。
- 早期联合检查为 **163 项中 160 通过、3 失败**，三项均为原请求通知等待超时；相同代码随后精确复跑 **3/3 通过**，完整单文件复跑 **61/61 通过**。首次失败与复跑通过分别保留，根因未确认；最终冻结完整回归的通过不改写这段历史，也不构成已修复并发时序问题的结论。
- 受限环境中的临时目录 `EPERM`、回环 HTTP `EACCES` 失败与获准普通 Node 环境下的复验分别记录于专项证据；没有将环境失败计为业务通过。普通测试进程使用独立临时工程与测试端口，没有启动独立 Codex 环境或初始化沙箱账户。

## 验收适用范围

上述完整回归证明冻结源码上的自动化软件行为；专项中的受控宿主、图片参数和恢复结果依各自证据适用。固定产品地址为 `http://127.0.0.1:4325/`；该地址的浏览器操作、真实宿主及聊天收发、真实图片质量和图片工具实际并发分别维护现场证据，不由自动化通过数量替代。

各票的现场结果由[浏览器验收](browser-acceptance.md)及相应票内证据维护。P02/P04/P07/P13已结合新增现场与原受控验证完成；其他票未验条件保持各自边界。

## 身份路径修复与最后增量

真实原挑战的Windows路径重复反斜杠导致字符串比较拒绝同一文件。修复提交`4d36872a35d0861efda58c01048b3c328316cdd4`以`8044ca5d441b959a59a515906c18e38b49b8ef88`合入，仅调整身份适配器的绝对路径规范比较并补对应测试，原身份、摘要、时间窗与回执核验保持。

| 阶段 | 实际验证 |
| --- | --- |
| 修复交付前 | 身份适配器60/60通过；`current-session`及`local-codex-probe`关联63/63通过 |
| 合并后8044节点 | `local-codex-identity.test.js`60/60通过，0失败、0取消、0跳过；差异及空白检查通过 |
| 最后双轴静态审查 | `2d9971ee..8044ca5d`，fresh Standards与Spec代理各新增0、未解决0；不属于新增运行结果 |

来源：[合并验证](merge-validation.md)及主代理收到的两轴独立增量回传。**8044新源码没有重跑完整1461项**；84节点的完整回归、修复前后窄回归及静态审查分别适用，不能合并成新源码全套通过。

## 固定地址与真实主聊天补证

- P02：实际设置入口、定位失败、九项未知、不存在路径错误、输入保持及返回同工程；真实用户配置保持，成功私有配置保存与重开由隔离94项联合验证证明。
- P04：真实原`first-main-c79ff3b342d163f386213a4f8237cb8a309fbeb3f297fcd2c27bca322f73788c`有限等待、原操作核对、停止等待与独立重连分别有效，高级记录和刷新原输入保持；超时、保存失败与迟到故障沿94项受控链。
- P07：两个真实IAB标签查看同一`p07-local-cancel-20261110`，恢复完整输入后未开始；标签2取消、标签1回列表同步消失。取消GET为200、cancelled、空requestRefs及request:null；历史79c5草稿未取消，页面和素材保持。见[取消持久核对](p07-cancelled-check.json)。
- P13：新建、正式备份独立副本引导、真实项目选择焦点、稍后选择持久及返回原输入已现场核对。沿独立批准的原主聊天核验，原completion返回200/ready，planning复用同thread；[源工程双职责快照](local-qa-snapshot-114.json)revision114保存两职责，revision111历史快照另存。原奖励工程及原素材保持。

真实身份依据：[只读身份诊断](source-main-identity-diagnosis.json)、[同原completion](source-main-original-completion-02.json)、[planning复用](source-main-reuse-planning.response.json)。浏览器创建交互超时、公开ensure继续和原completion完成分别记录，没有将queued或HTTP后续成功写为完整浏览器创建成功。各票原零调用历史保留其阶段；这些流程未产生图片调用或图片质量结论。

## 更换项目后的职责复用增量

补修`73529226c3036a99a2ac9afe014d5e8bfb82b102`合入`2faff3e3ba43f5bcc4864c7c4c124e41fe4fb0fe`：同工程、同当前宿主/项目/聊天，兼容历史匹配原槽且没有currentSession，当前身份具有独立核验证明时才允许另一职责复用；原兼容历史不改写，跨工程及不同身份保护保持。交付前关联 **89/89通过**；合并后定向current-session **5/5**、conversation-bindings **12/12**，合计17项窄增量通过。两轴独立静态审查各新增0、未解决0，见[合并验证](merge-validation.md)及主代理回传。84完整1461、8044适配器60、2faff合并17分别适用，新源码完整回归没有重跑。

P05现场已在固定4325实际预览源/候选、原双职责、在途影响并明确确认。真实候选由正式桌面创建，同原说明经Codex队列形成原生userMessage，原返回补存与后续独立挑战成功分别列证，不写为用户手动发送。[成果保护](candidate-project-protection.json)确认只有revision与conversationBindings变化，其他全部顶层及各内容摘要相同；[revision117快照](local-qa-snapshot.json)保存候选同thread双职责并经产品冷开核对原文字、位置、尺寸及样式。不存在的savedStyles正式具名版本不扩写为迁移。

该阶段P06本票明确采用受控元数据制造失效、受控外部返回验证接续全链；177项、原owner26项及精确2项证明相应软件行为，当前浏览器状态、核验时间、管理入口、返回及冷开已补证，全部适用项成立。没有实删/归档/移动真实聊天，也没有同项目真实失效后换另一聊天的现场样本；这是证据分类边界。P05项目更换不冒充此样本，真实源/候选原生契约仅辅助证明真实身份能力。该历史节点P05、P06按票内证据完成；P06后续因到期预检联动重新开放，见当前收尾状态。

## 原生命令解析与P09最终补证

修复`e21bd308990ec3e319a04afdb68b14f5ca88a5cd`合入`a5dd39ba64e4ca5e616611f68090094bc9f1c534`，无法解析的无关原生命令返回null并继续核对其余候选；只有实际匹配的冻结命令才可通过，原身份、摘要、图片和时间窗要求保持。交付适配器61+宿主诊断10合计 **71/71通过**，合并后同组 **71/71通过**，0失败、0取消、0跳过。`2faff3e3..a5dd39ba`双轴独立静态复核各新增0、未解决0。来源：[合并验证](merge-validation.md)及主代理双轴回传；84节点完整1461结果不外推为a5dd完整回归。

P09实际候选cwd为`E:\P0021\art\UI\备份`，不同于安装`E:\LayerScene`。[planning原诊断](cross-project-planning-diagnostic-state-02.json)及[editing原诊断](cross-project-editing-diagnostic-state-01.json)均GET200/verified，七文件原字节摘要及原生imageRead成立；解析补修后查询同一原诊断，没有重投。[文字预检](target-text-preflight.response.json)于10:00:42.130 UTC返回ready:true，匹配当前editing binding、available/idle和六规则manifest，任务资料及宿主访问ready。

固定4325浏览器在限定文字输入后核对能力：先显示六文件待核对和恢复动作，原诊断完成后再查能力、资料及宿主访问已验证，返回原功能保持完整`codex-instruction`；未提交业务，原文字仍为“原始文字”。结合原111/104项受控交接及唯一投递，P09八项适用条件成立并完成。真实为E盘不同目录，C/E跨盘受控；imageGeneration仅native-tool-catalog，图片执行及质量另列，历史零调用阶段保持原义。

## 当前收尾进度

单文字链结束时产品源码3c19afad、PID13452，统一地址4325。当前已整合下文两组补修并恢复原环境PID27764。全局138票为124 completed、3 wontfix、11 open，本轮完成P02/P04/P05/P06/P07/P09/P13、U07、W08共9票。P06到期预检差项使中间状态短暂为123/3/12，修复合入并按票内受控/现场口径复验后恢复完成；发布115/3/20保留为历史快照。

[P12独立复核](../portable-codex-connection/evidence/20261110-P12-acceptance.md)已交付，七张整票前置重新成立，其自身1/4/5核对、2/3/6开放结论保持，不重新启动或改写证据。U06/U13仍整票阻塞，W07按用户要求等待完整插件能力。

10:03原接入到期、[10:19预检ready](target-text-preflight-02.response.json)是补修前真实HTTP事实；当时未尝试业务，最终到期拒绝仅为静态/受控门禁证据。当前TTL3c19afad已独立列出currentSession过期并ready:false，P09原资料核验与宿主可用性保持，原诊断不重做。

插件补修4c0430d8与固定scope保持；用户重载后实际读取同批准目标成功。额外批准1次原接入续期已核验保存，唯一原文字请求真实回流、明确采用保存及同地址冷重开通过。实际MCP Apps面板仍未观察；[单文字真实链](zero-text-01.real-chain.md)与[账本](zero-image-authorization.json)分别列出边界，文字1/1、图片0。此前凭据失败与Transport closed保留当时事实。

## 当前增量与现场边界

插件14/14专项、TTL139/139关联、新增HTTP/UI两条2/2及TTL合后14项分别通过；插件和TTL的全新双轴静态审查均0发现，见[插件审查](plugin-review.md)、[TTL审查](ttl-review.md)及[合并验证](merge-validation.md)。这些窄回归不累计为当前3c19afad的新全套结果。

固定4325实际验证：过期独立阻塞→editing沿同原operation准备本地挑战→显示精确参数→返回原完整文字；原项目、素材和副本revision117保持。[核验保存](browser-acceptance.md)点击被平台审批拒绝，动作没有执行，未取得实际HTTP403或真实成功。按P06#8及P06/C08受控元数据/外部返回口径，已有受控恢复、现场反馈和返回足以闭合P06；该段为追加授权前现场；后续真实原生续期及单文字回流见[新增现场](zero-text-01.real-chain.md)。

## a5dd39ba完整回归终态

源码节点a5dd39ba64e4ca5e616611f68090094bc9f1c534；[启动清单](final-regression/full-regression-start.json)、[最终结果](final-regression/full-regression-result.json)、[完整日志](final-regression/full-regression.log)。2026-11-10T10:04:05.559Z开始、10:39:19.347Z结束，耗时2,113,788毫秒。121文件、1468/1468通过，失败/取消/跳过/todo均0，退出0；TAP顶层1..1405包含子测试后总计1468。

启动HEADfaa51ab2、结束HEAD60adf28e，期间仅文档变化；496受跟踪源码文件摘要前后同为78c6819d1c1e17d5c1c64e722fb99a7171130a6f211ba307f389a69c09c19f8d，sourceUnchanged=true。日志SHA-256：c9a21f558d81aeca0756484884732a36d7e631920db91c4287cc0f26b18afad6，主代理重新计算一致。

该完整结果适用于a5dd源码。后续插件凭据与直接交付有效期补修另以其提交和专项验证记录，不改写本次源码摘要或总数；真实面板、图片质量及原生图片并发继续分别验收；单文字真实回流已独立留证。

## 当前采用视图与原连接说明增量

插件1b535bcc初版19/19，57da6bcc补修21/21，两位独立审查者各自受控面板8/8；原执行终态与当前采用事实分别展示，附加读取超时不丢失原回执。[独立双轴审查](candidate-state-review.md)最终Standards0、Spec0。本地0.1.2缓存与scope保持已留回执；真实宿主同原请求查询仍为旧版形态，最新加载及实际面板未验。

P12原说明05b1b377初版六文件148/148；全新实施者26265ae2补修六文件158/158，最终两入口51/51，独立Spec针对性复验10/10。到期及跨工程残留问题闭合，[双轴复验](p12-handoff-review.md)最终0/0；合并后语法、链接及固定差异检查通过。这些专项不累计为新全库结果。

[P12真实现场](p12-live-chain.md)完成清洁设置与源接入，原草稿保存；候选身份回写HTTP403后停止，原单到期，诊断及文字均0。保存副本后原环境与QA119恢复，原工程、素材、配置及用户修改保护核对通过。该真实失败及到期不是验收通过，P12、U02和其余适用未验票继续开放。
