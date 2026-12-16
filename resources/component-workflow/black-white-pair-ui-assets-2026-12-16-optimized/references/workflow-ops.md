# 运行维护入口

`scripts/workflow_ops.py` 提供透明优先及旧两步父契约的确定性维护命令，不调用生图工具，不替代用户授权、工具调用事实或内容审核。旧直接透明任务继续使用原 `workflow_guard.py` 入口。以下参数必须替换为已核实的真实绝对路径和实际锁身份，不能原样执行示例占位值。

## 保存环境自检

`python scripts/workflow_ops.py preflight <实际输出父目录>`

首次正式调用前执行一次；同一环境、输出父目录、目录权限及保存实现下，续跑和其他图片执行者复用已通过的报告，不因换执行者或恢复任务重复自检。相关条件变化或出现保存故障时重做。命令在指定父目录创建唯一 `.ui-assets-preflight-*` 目录，用本地合成诊断 PNG 经过私有暂存、规范候选安装、硬链接交付、字节摘要及 Windows ACL 检查；不产生生产清单、账本、确认回执或图级锁，也不调用 image_gen。保留夹具与 `report.json` 便于核对，输入发现须排除此目录。仅清单任务无需自检。

v2 报告分别输出 `storage.status`（pass/fail）、`reader_access.status`（本命令没有以目标桌面账户实测，因此为 unknown）和 `desktop_open.status`（unverified）；不再输出概括性的 passed。storage 通过证明保存字节未改变并检查了继承读取规则。ACL 报告列出 SID、Allow/Deny、继承状态和 SDDL，`observed_inherited_read_sids` 只是规则观察，不是目标账户有效权限证明。旧 v1 报告的 passed 也只能解释为保存链路通过。

保存失败先修环境，不发起生图。目标账户读取或图片程序打开未实测时如实报告未知，不把 storage=pass 当作这些结果，也不因此追加重复审批。确有拒绝访问或输出目录不授予读取时，继续范围内诊断与修复，只暂停依赖该问题解决的步骤，不扩大全盘权限。

## 暂停

`python scripts/workflow_ops.py pause <图级输出目录> --owner <当前owner> --run-id <当前run_id> --fencing-token <当前token>`

先通知执行者停止新预留和派发，再由当前有效持锁者运行。命令持久化契约绑定的 `workflow-paused.json`，阻止 `two_stage_workflow.reserve` 新预留，不改变已有状态或次数。保留锁以允许同一持锁者完成已返回结果的保存、审核和交付；不自动释放或终止工具，不声称已经没有在途调用。实际派发前仍须检查最新用户停止要求和暂停标记，不能仅凭先前预留获得继续派发的依据。

尚有 `call_reserved` 的真实派发事实须另按 `io-queue.md` 记录；暂停快照不能证明已派发、未派发或后端已取消。过期或损坏锁保留原位，不删锁绕过；已有有效调用先保全返回证据。暂停标记存在时仍可调用准备/保存恢复入口，但不得新预留。

## 续跑

正常续跑只核对契约、账本和产物，不预先批量扫描旧图 ACL，也不运行 `repair-access`。先运行 `python scripts/workflow_ops.py status <图级输出目录>`。用户或平台明确续跑且已核实旧执行者结束后，运行：

`python scripts/workflow_ops.py resume <图级输出目录> --owner <新owner> --run-id <新run_id>`

命令重新验证契约、所有阶段和产物；沿用本次身份的有效锁，仅接管已过期锁或创建缺失锁，不抢占其他有效持锁者。父锁取得后若阶段锁仍被占用，报错并保留现场及暂停标记；等待原持锁者结束/lease 过期，再以同一身份重试，不删除锁。成功后归档暂停记录，返回父/当前阶段锁与 `summary.next_action`。接管只更新锁，阶段账本身份由下一次 `prepare_next` 的原受锁事务同步。

命令本身不预留、不派发、不回补、不解锁失败项。`call_reserved` 仍必须核对原调用，不能自动重发；`dispatched` 恢复同一返回结果；`done` 不重生。是否继续由最新用户范围、原预算及 `next_action` 共同决定。

新透明优先任务的图级连续超时熔断由脚本阻止新预留／派发。普通 resume 保持熔断；核对原调用及明确续跑依据后，可在上述 resume 命令增加 `--circuit-reset-reason <实际核对和续跑依据>`，或调用 `resume(..., circuit_reset_reason=...)`。恢复位置绑定当前父契约与已预留顺序，不删除历史、不增加预算、不自动解除组件归属阻塞。跨图批次熔断仍须父协调者核对，不能凭本图恢复清除整批停止要求。

## 权限故障

仅实际权限故障或用户明确要求处理旧图时，读取 [Windows 图片权限故障处理](windows-permission-recovery.md)。`repair-access` 不属于上述自检或正常续跑步骤。
