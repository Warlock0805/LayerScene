---
name: black-white-pair-ui-assets
description: 根据游戏 UI 截图、组件清单或独立图片生成独立透明 PNG 与背景单图，支持组件识别、单件视觉验收、透明优先生成及中断续跑。
---

# UI 组件图片生成

交付独立组件，默认由后续人工调整界面中的大小、位置与排布。保持原图的主体、主要比例、关键结构、样式与配色，允许不影响辨识、风格和使用的轻微差异，不要求100%精确或逐像素还原；不按功能名重新设计，不猜模糊细节。原始 PNG 尺寸、像素和 alpha 保持不变。默认生成路线不本地处理图片；用户明确授权本地派生时另存产物并记录来源，按同一口径验收，见[交付衔接](references/qualification.md#授权复用与本地派生)。

默认验收版本为 `standalone-components-v1`：检查单件，不生成区域组合、不做配套占位，不因其他组件缺失、画布留白、整体等比缩放或位置差异拒收。单件叠深浅纯色底是透明质量检查，仍须做。明显内部拉伸、关键结构错误、裁断、错误孔洞和可见背景残留仍不合格。明确要求直接替换或整屏适配时另立相关约束，不能默认为每个组件增加布局验收。

叠境组件制作（含单图、批量、继承和续作）先读 [图片级交接](references/compact-execution.md#叠境图片级制作) 与 [角色隔离](references/subagent-isolation.md)，按已授权范围由全新图片协调者执行。

## 按任务读取

| 当前任务 | 必要材料 |
| --- | --- |
| 识别组件、编制或修订清单 | [组件识别](references/component-identification.md)；边界和命名示例见 [组件示例](references/component-knowledge-base.md) |
| 新建批次 | [透明优先路线](references/transparent-first-workflow.md)、[单件规格和审核](references/component-fidelity.md)；保存环境检查见 [运行维护](references/workflow-ops.md) |
| 已确认批次正常执行 | [执行入口](references/execution-ops.md)、[运行与交接](references/compact-execution.md)；仅加载当前阶段必要的验收项 |
| 单件内容或透明问题 | [内容与透明验收](references/failure-checklist.md) |
| 拆分归属、交付报告 | [组件交付](references/production-quality.md)、[合格投影与迁移](references/qualification.md) |
| 图级收尾核验与计量 | [一次收尾报告](references/closeout-report.md)，复用原终检和调用证据 |
| 隔离执行者 | [角色与隔离](references/subagent-isolation.md)，按角色加载，不复制整批历史 |
| 保存、归属、状态恢复 | [结果接收](references/result-handoff.md)；底层事务见 [阶段事务](references/io-queue.md) |
| 重试、超时、返工 | [重试与停止](references/retry-policy.md)；未派发恢复见 [受保护恢复](references/standalone-migration.md) |
| 旧契约或用户明确要求组合适配 | [旧两步及复测](references/two-stage-workflow.md)、[旧组合规则](references/legacy-composition.md) |
| 提示词与权限问题 | [提示词说明](references/prompt-original-fast.md)、[权限恢复](references/windows-permission-recovery.md) |
| 优化评估 | [测量与实验](references/optimization-evaluation.md)，未实测不承诺速度、成功率或 token 收益 |

已可靠掌握且未变化的规则和观察直接复用；恢复后无法可靠保留时重新查看必要图片。正常执行不读取全部脚本、测试或历史资料。

## 范围与授权

只处理用户指定范围。每图保留源图同级 `{原图名称}(组件列表).md` 五列权威清单；清单决定成员和拆分边界，源图决定外观。先完成整批系列识别、排序、去重和 validate-series，核对路径、行数与实际件数，再一次确认范围、路线与预算。确认前不建生成账本、锁或图级生成目录，不调用生图。仅清单任务完成校验后结束。

已有有效授权持续生效，无需重复确认整批。范围、生成规格、额度或验收标准实质改变时只核实变化部分；普通执行选择不新增审批。新确认回执 v2 保留完整批次成员与摘要，运行时验证当前成员文件，独立成员修订不拖停其余成员；旧 v1 回执及旧契约不自动改写。验收版本与生成版本分别记录，迁移入口见 qualification；改验收不得借机改提示词、参考、预算或重发未知调用。

## 生成与执行

预留前按[源证据与制作方法](references/component-fidelity.md#源证据与制作方法)优先核对可复用成果、输出类型和需要控制的变量；范围内普通选择不重复审批，方法或补全约定发生实质变化仅核对尚未授权部分。AI 生成仅用当前内置 image_gen，核对实际 schema。完整冻结提示词、参考及 tool_options 原样调用；参考通过 referenced_image_paths 显式绑定。未暴露的参数、型号不猜测，不用 API/CLI 替代。缺少冻结参数时停止受影响派发。

新生成路线仍为 transparent-first-v3：direct 成功交付；实际审核失败才进入 solid，合格中间图再进入 alpha。direct/solid 引用原始局部，alpha 只引用合格中间图。direct/alpha 的 transparent_background=true，其余 false。solid 失败不进入 alpha，alpha 失败不重做 solid、不换色、不重置额度。合格透明 solid 可原字节直交。

direct 内容最多 1 次，solid、alpha 各最多 2 次，共享一次合法超时回补；前景总预留最多 6，单图最多 4，更小的用户预算优先。成功即停止；双联只适用旧契约，不能计透明成功。每个前景冻结实际观察得到的局部参考与 v3 单一视觉规格，选色依据原图关键边缘和真实效果。

新建 single 单图也须提供已观察的局部身份与单件视觉规格，使 single 及 recovery 的最终冻结请求绑定局部和关键规格；全屏背景可将全图作为局部。旧契约保持其原输入，不因更新自动迁移。

alpha 仍每次使用全新 fork_turns="none" 执行者；同组件、同系列串行，不同系列最多两个图片任务。此限制不因优化自动放宽。平台不允许委派时遵守平台规则，仅继续不依赖隔离的工作，不擅自改为带历史上下文的 alpha 调用。

先确认执行者、输入、保存链路和独立结果位置已就绪，临派发才预留。正常循环为 `advance --work → 生图 → accept-return → 实际单件审核 → advance --work`。advance 合并已有审核的提交、交付、合法收尾；新验收版本还推进已有真实驳回且仍有原额度的内容重试；连续两次内容失败先返回针对性检查边界，见重试与停止。超时、未知派发和其他阻塞不会自动转成内容重试。

收到返回立即 generatedImage(result)，持久化同一完整对象和原 PNG；完整返回只保存一次，交接只传路径、摘要与 attempt。保存失败先保全返回，未知归属不扫描共享目录猜文件、不再次派发。同环境保存链路自检复用，实际环境变化或保存故障才重做。

## 审核与恢复

每个新候选实际对照原始局部；alpha 还核对中间图有无损伤。使用单一规格的稳定 ID 填写具体观察和状态，程序只补固定字段，不造 pass。透明候选检查真实 alpha、完整分布和原尺寸深浅底；RGBA 标签、少量透明像素或工具成功不证明合格。不可见低 alpha 残点不单独拒收。已有有效预览只生成一次并复用。

同一组件连续出现相同缺陷时，下一次预留前做一次针对性检查并保留证据：核准源图与规格、参考是否充分，以及下一次具体增加的有效修正依据。区分源误读、输入遗漏、参考冲突与方法控制不足；提示词强调不等于工具支持硬轮廓控制。排除裁剪留白和邻接元素后再量测主体，近似量测不直接形成新的精确拒收阈值。无法有效修正时写明替代方法或缺少的具体条件，保留状态与剩余额度。发现规格错误时另立显式纠正修订，先实际复核已有 PNG；保留旧规格、审核、调用与原字节，不自动把旧失败改成通过。

一名审核者完成完整单件视觉检查。父级核验归属、摘要、数量和缺件；发现疑点、材料改变或用户明确要求时才重新看图。原生新契约中有效单件审核与交付直接投影为最终合格，不再追加模型总结或批量 qualify。候选、失败、中间图、正式图和历史记录均保留。

沿用原契约、锁、账本、预算和冻结输入，不自动迁移旧策略。活动事务边界刷新有效租约；已过期不伪造刷新，保全返回后走官方恢复。结果未知、未审核和保存失败不是质量失败。明确未派发且执行者已结束的预留可使用受保护阻塞入口，保留次数，不退预算、不重新排队。

真实工具等待达到五分钟才可按专用事务登记超时；停止等待不证明后端取消。叠境确认的 `stopConditions` 含 `five-consecutive-infrastructure-failures` 时，初始化 `two_stage_workflow.initialize` 传 `infrastructure_failure_limit=5`。工具已结束且报告连接错误、断流或服务异常时，立即按[异常登记](references/retry-policy.md)执行 `defer-infrastructure`。前 4 次保留原预留并继续 advance，连续第 5 次暂停本批新增派发。真实图片回执清零。其他契约沿用原连续两次超时熔断规则。孤立组件阻塞不取消独立已授权组件。运行器检测到版本改变停止新请求；在无在途本地事务边界保存返回、退出旧进程、启动全新进程，不能混用模块或重发未知调用。

## 完成与汇报

advance 到 finished 或 closeout 已完整终检，不重复串联 status、validate-progress、progress-stats、can-finish。原调用证据齐全时，一次 closeout_report 完成成品绑定、返回核对和计量，父级读取同一短回执。事务已返回下一动作就直接执行，必要实时核对才 inspect。日常报告用 summary/batch-summary，发生结果、阻塞或结束事件才 batch-changes；快照不能调度。

can_finish、workflow_ended、全部交付和全部合格分别报告。缺件、阻塞、备用纯色图和失败件明确列出。实际调用、token 或服务端用量无证据时为未知，不用预留、文件大小或字符数冒充。主对话仅报必要进度、阻塞、最终结果和报告入口，详细证据保留在文件中。

## 叠境混合制作

同用途、同轮廓、同材质且仅色区变化时，每个固有配色占一行，observations[].palette 填同一 group、difference 为 color、target 为 #RRGGBB 中间色、evidence 说明对应部位和目标色依据。可选 protect 按母版原像素填写 x、y、width、height 矩形。instanceDetails 按位置填写 occlusion 遮挡率、completeness 完整度（均为 0 到 1）。造型或材质有变时单独列件。疑问记入 question。同色纯置灰使用实例 presentation.grayscale，交互独立填写。普通文字和独立覆盖层按原归属保留。先核对同工程同风格同用途及对应配色的手修标准与合格版本，保留已有手修绑定。只对制作计划中缺少的基础件确认调用，母版技术合格后由叠境自动派生。复用、改色、置灰均新增调用 0 次。派生失败仅核对相应组，禁止改为逐色生图。
