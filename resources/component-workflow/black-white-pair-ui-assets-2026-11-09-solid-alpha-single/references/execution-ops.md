# 合并执行入口

`scripts/execution_ops.py` 合并确定性的本地机械操作，不调用 image_gen，不填写视觉通过，不改变参考、提示词、参数、预算或交付像素。原独立事务入口继续兼容。

## 调用与返回

CLI 使用 `python scripts/execution_ops.py <operation> --request <请求JSON绝对路径>`。请求只包含路径、标识、摘要和审核记录，禁止内嵌完整生图返回对象。也可直接调用同名 Python 函数。

| operation | 请求字段 | 返回与下一步 |
| --- | --- | --- |
| advance | output、owner、run_id、fencing_token；可选 review | 按 compact-execution 的模型边界协议连续收尾并最多准备一个新调用；完整审核仍由模型提供。 |
| prepare-call | output、owner、run_id、fencing_token | 返回唯一 attempt、已消费许可及完整 frozen_input；唯一执行者仍须实际检查停止要求并按原参数调用内置 image_gen。再次运行不会重新发放同一许可。 |
| accept-return | 上述四项，以及 component_id、phase、attempt_id、result_json_path、expected_result_fingerprint、expected_image_sha256、forwarded | 复用 result_receipt 接收同一原对象，确认回执、保存候选并生成原尺寸深浅底预览；返回 saved，visual_status 仍为 pending。 |
| reject-reviewed | output、owner、run_id、fencing_token、component_id、phase、attempt_id、candidate_sha256、reason、review | 持久化真实失败并同次返回下一动作；不重试、不派发、不移动候选。 |
| commit-reviewed | output、owner、run_id、fencing_token、component_id、phase、attempt_id、review_note | 实际看图后传入完整审核记录，按 reviewed、committed、done 的原事务提交；最终阶段原字节交付，普通 solid 只完成中间图。 |
| inspect | output | 完整核验权威状态，返回 next、next_action、预算和完成标志及计数，省略逐次历史；需要完整证据时使用原 status。 |
| checkpoint | output | 完整调用 status 校验后保存 status-snapshot.json，含 captured_at 和 display_only；CLI 只输出短摘要，完整快照保存在文件。 |
| summary | output；可选 detail=true | 快速读取展示快照，默认短摘要，返回 age_seconds、artifact_integrity_rechecked=false；明示快照时间，不能用于调度、预算或交付。 |
| batch-summary | outputs：显式图级目录数组 | 只读各图快照，分列时间和缺失项；不自动扫描历史 PNG。totals_complete 只表示每图有快照，不表示数据同时刻、最新或图片完整。 |
| batch-changes | outputs；cursor：图级目录外的 *.display-cursor.json | 返回相对上次展示的变化和快照总计。游标由父级单一写入者持有；缺失、冲突和未知派发也计入变化。changed=false 不触发重复叙述。 |

实际调用结束后仍先执行 generatedImage 并保留同一返回对象，持久化完整结果与双摘要，再使用 accept-return。alpha 仍由独立执行者完成。合并入口不接管其他执行者的锁。

## 中断与审核

- 许可已消费而实际调用未知时保留原 attempt，不能再次运行 prepare-call 碰运气。
- 接收中断后，只能用相同 attempt、同一完整结果和相同摘要重试 accept-return。已 saved 的候选可恢复预览，保存失败不触发生图回退。
- 提交中断后，以相同审核记录重试 commit-reviewed；不能更换候选或修改审核后绕过门禁。
- 审核预览由共用 audit_preview 实现，包含完整 alpha 直方图。accept-return 已返回的有效预览直接复用，不另运行 inspect_alpha 重建同一材料。恢复接收时校验候选、预览摘要及合成像素，完整材料不重新编码或写入；旧 QA 保持原格式。预览和 pending 记录不代表视觉通过；必须实际核对源图及单件深浅底；默认不做区域组合。
- 图级 advance 到 finished 或执行 closeout 时已做完整终检，不再串联父 can-finish / status 或各阶段 validate-progress。旧独立入口和异常定位才单独使用底层检查；展示快照不替代终检。

## 校验复用边界

路径、契约及状态快照只存在于一次只读调用。相同文件的字节、PNG 检测和父契约验证可在该调用内复用。字节完全相同但路径不同的 PNG 也可共用解析和 alpha 统计，但每条路径仍独立检查重解析点并计算摘要，输出类型判定保持独立。最外层返回前重新读取全部依赖摘要，发现变化即失败。仅恢复时间戳不能绕过内容检查；返回字典的修改不会污染缓存。

快照内禁止工作流写入。每次保存、派发、审核提交仍重新检查实际锁、状态和预算。只读调用返回释放路径与授权快照，不产生持久信任文件。显式本地计算会话可跨操作复用按当前版本和原字节 SHA-256 绑定的 PNG 校验/alpha 统计，最多 256 项；所有路径仍重读摘要并复核。校验异常清空该计算缓存，进程结束释放；详见 compact-execution.md。不同版本的运行库必须在同一工作进程内保持一致；在无在途本地事务的安全边界切换，不热替换正在执行的模块。

prepare-call 的预留流程只建立一次内部已校验计划，创建阶段复用该计划，不再重复查询整图 status。计划不从请求 JSON 或展示快照读取，也不跨操作缓存。预留写入后，claim_dispatch 仍独立完整核验当前状态，检查暂停、锁、熔断和冻结输入，再消费唯一许可；不能删除该检查来追求单次扫描。

## 展示、审核与排队

整图收尾、恢复核验或确实需要刷新展示基线时运行 checkpoint；同一事件不再连续运行 status、checkpoint 和逐阶段审计。日常汇报优先 batch-summary，缺快照或快照滞后就说明覆盖范围，只刷新用户确需的图。旧批次报告若遍历每图 status，应改用此展示入口，不能只添加一层外壳后继续全量扫描。正式完成仍查权威状态。

单件审核和父级完整性核验的分工见 production-quality.md。父任务优先安排符合依赖的下一张已授权图片，再整理不阻塞派发的展示报告。现有两个图片槽位和同组件串行规则保持；未保存、未知调用和 alpha 隔离不能为提高利用率跳过。具体规则见 subagent-isolation.md。

## 上下文与耗时

- 每个执行者只加载本角色、本阶段需要的规则；同一上下文内未变化的规则与视觉事实复用。交接传路径、摘要、当前动作及未解决问题，不重复附上整批状态、完整 skill、其他图片和已结束历史。
- 正常推进优先 advance --work；仅需实时核对且没有可复用事务结果时用 inspect；失败定位时才取当前组件历史。完整回执和审核记录写文件，子智能体只返回 compact-execution.md 的一行机器回执。正常路径不再追加文字总结或重新打印整个证据文件。冻结提示词、实际调用参数及必要视觉输入保持完整，不能为省 token 截断。
- local_seconds 仅为事务主体耗时。local_runner 在同一请求的 timing.json 分列版本/绑定检查、请求落盘、事务及回执落盘，并记录 request_seconds 和同进程前后请求间隙。统计文件自身落盘、标准输出交付和进程启动不在其中；缺记录保持未知。请求间隙可能包含生成、审核、调度及等待，不能归因于某一种。真实生图和看图耗时仅在有对应工具起止证据时归因；不新增模型往返或生图只为打点。并行操作耗时和不能充当墙钟总耗时。
- 在正常生产调用中比较改动前后的同类组件，报告样本数与失败/重试构成。离线脚本提速和文字输出缩减不能冒充整批提速或实际 token 节省。

## 失败与耗时汇总

需要定位瓶颈或准备下一批优化时，用 `python -B scripts/workflow_metrics.py --request <统计请求JSON>`；请求显式给 timing_files 和 progress_files 两个绝对路径数组（可为空）。只读取这些文件，不遍历批次、不写账本。可将 stdout 写入独立报告文件；不在每个组件结束时运行整批统计。

计时汇总同时给操作耗时和、已观测区间并集及覆盖跨度，分别解释，不能混用。缺失/损坏/重复绑定单列，未覆盖的生成、视觉审核和等待不填零。质量汇总按阶段和记录中的失败代码分组，仅统计已有驳回历史，不把超时、保存失败或未知派发计作图像质量失败。提供少量证据定位，不用关键词猜测造型失败细分原因，也不生成新的审核结论。

优先用高频已证实失败定位下一批的参考图准备或提示词模板改进；保留样本量与未分类项，少量样本不支持稳定成功率结论。当前批次的参考、冻结提示词、参数、预算和原 PNG 保持；验收标准仅通过明确授权的独立版本改变。统计不会自动改模板或把旧批次迁移到新策略。

## Token 用量

有会话用量日志时，显式指定文件运行 `python scripts/usage_report.py <会话JSONL绝对路径>`。工具只读该文件，读取最新累计计数，不相加每条累计值；不自动发现、读取其他会话或子任务。保留日志时间、覆盖范围、计数下降及缺失信息。

分列 input_tokens、cached_input_tokens、uncached_input_tokens、output_tokens；缓存输入已经包含在输入中，推理输出通常包含在输出中，不能重复相加。没有服务端记录的生图 token、其他执行者用量和金额保持未知。字符数或本地 tokenizer 结果只能标为文本长度估算，不能当成实际模型用量。没有精确到本阶段的计数时，不把整段会话累计数当成当前组件成本。

连续机械操作优先复用 `local_runner.py serve` 或同一 Python 进程的 LocalRunner；已有批次安全切换条件、短回执和最小任务包见 [本地执行与机器回执](compact-execution.md)。运行器不接管模型调用或视觉判断。

## 失败登记

reject-reviewed 的 review 沿用原 reject_content_and_persist 格式：普通内容失败写 content_status=fail 和具体 details；只有内容已通过而透明失败时，才写 content_status=pass，并提供原规则要求的 transparency_status、transparency_code 及完整 review_note。reason 说明失败原因，candidate_sha256 绑定实际看过的原候选。

同一 attempt 的相同驳回可恢复，候选、原因或观察改变则拒绝；未知调用、未保存、已提交成品不能通过此入口驳回。操作只登记失败并返回 next_action，不创建新调用、不重置计数、不跳过暂停或熔断。后续重试保持原预算和冻结路线；单件验收版本的 advance 可推进已真实驳回且仍有内容额度的重试。连续两次内容失败先返回 retry_review，按 [重试与停止](retry-policy.md#连续内容失败的针对性检查) 提交绑定当前历史的 retry_check；`--work` 直接返回所需上下文，无需重复查询。旧版仍停在明确处理边界。

## 单件版本与恢复入口

| operation | 关键参数 | 结果 |
| --- | --- | --- |
| plan-acceptance | 可选 archive_paths | 只读影响清单，不迁移、不派发 |
| adopt-acceptance | contract_sha256、scope、authorization 和锁身份 | 新增验收版本，原契约与历史保留 |
| review-standalone | events、previous_sha256 和锁身份 | CAS 追加真实单件复核 |
| block-undispatched | component_id、phase、attempt_id、evidence 和锁身份 | 明确未派发的原预留转阻塞，保留次数 |

具体字段及安全条件见 [迁移与恢复](standalone-migration.md)。预留只在执行者和保存链路就绪时进行，不为排队提前消费许可。accept-return/commit-reviewed 等当前阶段事务在有效锁下刷新租约；租约已过期必须先保全返回并官方 resume，不伪造刷新。

usage_report.py 可用 --start-timestamp 与 --end-timestamp 指定日志中唯一且精确的累计计数边界，返回区间增量。边界缺失/重复、顺序错误、计数下降或跨会话保持未知；不把混有其他工作的区间用量归给单个组件。
