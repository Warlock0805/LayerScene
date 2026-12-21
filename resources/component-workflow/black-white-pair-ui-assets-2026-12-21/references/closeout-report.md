# 图级收尾报告

已取得本图真实 `advance/finished` 或完整 `closeout` 回执、原返回均已保全，并由原所有者正式释放图级及阶段锁后，使用 `scripts/closeout_report.py` 一次核对成品绑定、原返回、冻结参数和计量。它只读取本图及明确提供的证据，仅写指定的新报告文件；不调用生图、不释放锁、不修复或改写账本、不生成视觉结论。

```text
python -B scripts/closeout_report.py --request <收尾请求JSON绝对路径> --report <图级目录之外的新报告JSON绝对路径>
```

stdout 只返回报告路径、摘要、合格计数、已核原返回数和未核预留数。父级读取这份回执；完整细节仅在存在疑点、输入变化或用户要求时展开。常规收尾不再分别要求执行者和父级重复整理同一份说明、核验、统计和交接文案。

请求字段：

| 字段 | 内容 |
| --- | --- |
| `output` | 本图绝对目录 |
| `finished` | 原终检 `result.json` 的 `{path, sha256}`，摘要针对文件字节 |
| `calls` | 已返回 PNG 的原调用索引数组，每个 attempt 一条 |
| `timing_files` | 本图显式计时文件绝对路径数组；允许为空，未覆盖不补零 |
| `usage` | 可选 `{log, start_timestamp}`；明确主会话日志及其中唯一精确起点，一次读取至最新计数 |

每条 calls 含 `attempt_id`、`actual_call`、`result`、`tool_png`、`candidate`；后四者均为 `{path, sha256}`。result 是保存一次的完整工具对象，tool_png 是该对象明确返回的本地原图，candidate 是同次已入账候选。不得打印、重写或重复传输完整对象。

actual_call 使用 `actual-imagegen-parameters-v1`：`{schema, tool:"image_gen.imagegen", attempt_id, parameters}`。parameters 保存真实调用的完整实参，包括 prompt、referenced_image_paths 和实际暴露的生成选项。记录必须在真实调用边界保存；不能从冻结输入事后复制一份来冒充实参证据。收尾逐字段比较实参与原预留绑定，并将原结果指纹及 PNG 摘要与当前或历史接收回执核对。本地摘要不提供服务端调用认证；实际调用与收费统计继续依据真实工具记录。

`closeout_verified` 表示本次终检、正式文件绑定及已预留 PNG 调用证据均通过本地核对；合格数量仍取原审核投影。`verification_incomplete` 表示有未核预留或损坏的计时记录，缺口列在报告中。错误、结果未知、明确未派发和历史不同格式证据继续沿其已有正式核验入口处理；不能将未核预留算成零次调用、内容失败或新的派发许可，也不能用本报告替代尚未覆盖的专项核验。

JSON 报告包含当前核验的摘要、正式图与候选绑定、原返回核对数、未核 attempt、计时和主会话用量。它是证据快照，后续派发、预算和交付仍使用实时权威事务。报告不会覆盖已有不同文件；需要更新时使用新的报告路径。
